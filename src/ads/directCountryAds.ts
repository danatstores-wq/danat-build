import AsyncStorage from '@react-native-async-storage/async-storage';

export type DirectCountryAd = {
  id: string;
  countryCode: string;
  advertiserName: string;
  imageUrl: string;
  clickUrl: string;
  startsAt: Date;
  endsAt: Date;
  displayDurationSeconds: number;
  placement?: 'country' | 'home';
};

const WORKER = 'https://danat-build-media-worker.danatstores.workers.dev';
const APP_ID = 'danat-build';
const ALLOWED_COUNTRIES = ['LB', 'AE', 'SA', 'QA', 'KW', 'OM', 'BH', 'EG', 'IQ'];
const lastShownKey = (countryCode: string) => `directCountryAds:lastShown:${countryCode}`;

/**
 * Cloudflare supplies the visitor's country code at the edge. The app does
 * not request location permission or collect GPS coordinates for ad targeting.
 */
export async function getActiveCountryAd(requestedCountryCode?: string): Promise<DirectCountryAd | null> {
  const requestedCountry = requestedCountryCode?.trim().toUpperCase();
  const countryQuery = requestedCountry ? `?country=${encodeURIComponent(requestedCountry)}` : '';
  const response = await fetch(`${WORKER}/v1/${APP_ID}/campaigns${countryQuery}`, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  if (!response.ok) {
    throw new Error(`Sponsored ads service returned HTTP ${response.status}`);
  }

  const result = await response.json();
  const countryCode = String(result.countryCode || requestedCountry || '').toUpperCase();
  if (!ALLOWED_COUNTRIES.includes(countryCode)) return null;

  const now = Date.now();
  const eligible: DirectCountryAd[] = (Array.isArray(result.campaigns) ? result.campaigns : [])
    .map((data: any) => ({
      id: String(data.id || ''),
      countryCode: String(data.countryCode || ''),
      advertiserName: String(data.advertiserName || ''),
      imageUrl: String(data.mediaUrl || ''),
      clickUrl: String(data.destinationUrl || ''),
      startsAt: new Date(data.startsAt),
      endsAt: new Date(data.endsAt),
      displayDurationSeconds: Number.isFinite(Number(data.displayDurationSeconds))
        ? Math.min(300, Math.max(1, Number(data.displayDurationSeconds)))
        : 6,
    }))
    .filter((ad: DirectCountryAd) =>
      ad.countryCode === countryCode &&
      ad.advertiserName.length > 0 &&
      /^https:\/\//i.test(ad.imageUrl) &&
      (!ad.clickUrl || /^https:\/\//i.test(ad.clickUrl)) &&
      Number.isFinite(ad.startsAt.getTime()) &&
      Number.isFinite(ad.endsAt.getTime()) &&
      ad.startsAt.getTime() <= now &&
      ad.endsAt.getTime() >= now
    )
    .sort((a: DirectCountryAd, b: DirectCountryAd) =>
      a.advertiserName.localeCompare(b.advertiserName) || a.id.localeCompare(b.id)
    );

  if (eligible.length === 0) return null;

  let lastShownId: string | null = null;
  try {
    lastShownId = await AsyncStorage.getItem(lastShownKey(countryCode));
  } catch (error) {
    console.warn('Could not read the last country ad rotation position:', error);
  }

  const lastIndex = eligible.findIndex(ad => ad.id === lastShownId);
  const nextIndex = lastIndex < 0 ? 0 : (lastIndex + 1) % eligible.length;
  const selectedAd = eligible[nextIndex];

  try {
    await AsyncStorage.setItem(lastShownKey(countryCode), selectedAd.id);
  } catch (error) {
    console.warn('Could not save the last country ad rotation position:', error);
  }

  return selectedAd;
}


/** Returns the active worldwide Home Ad, independent of the visitor's country. */
export async function getActiveHomeAd(): Promise<DirectCountryAd | null> {
  const response = await fetch(`${WORKER}/v1/${APP_ID}/campaigns`, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`Sponsored ads service returned HTTP ${response.status}`);
  const result = await response.json();
  const now = Date.now();
  const homeCampaigns = Array.isArray(result.homeAds) ? result.homeAds : result.campaigns;
  const eligible: DirectCountryAd[] = (Array.isArray(homeCampaigns) ? homeCampaigns : [])
    .filter((data: any) => data && (data.placement === 'home' || data.countryCode === 'WORLD'))
    .map((data: any) => ({
      id: String(data.id || ''), countryCode: 'WORLD', placement: 'home' as const,
      advertiserName: String(data.advertiserName || ''), imageUrl: String(data.mediaUrl || ''),
      clickUrl: String(data.destinationUrl || ''), startsAt: new Date(data.startsAt), endsAt: new Date(data.endsAt),
      displayDurationSeconds: Number.isFinite(Number(data.displayDurationSeconds))
        ? Math.min(300, Math.max(1, Number(data.displayDurationSeconds))) : 6,
    }))
    .filter((ad: DirectCountryAd) => ad.advertiserName.length > 0 && /^https:\/\//i.test(ad.imageUrl) &&
      (!ad.clickUrl || /^https:\/\//i.test(ad.clickUrl)) && Number.isFinite(ad.startsAt.getTime()) &&
      Number.isFinite(ad.endsAt.getTime()) && ad.startsAt.getTime() <= now && ad.endsAt.getTime() >= now)
    .sort((a, b) => a.advertiserName.localeCompare(b.advertiserName) || a.id.localeCompare(b.id));
  if (!eligible.length) return null;
  const key = lastShownKey('WORLD');
  let lastShownId: string | null = null;
  try { lastShownId = await AsyncStorage.getItem(key); } catch (error) { console.warn('Could not read worldwide ad rotation:', error); }
  const lastIndex = eligible.findIndex(ad => ad.id === lastShownId);
  const selectedAd = eligible[lastIndex < 0 ? 0 : (lastIndex + 1) % eligible.length];
  try { await AsyncStorage.setItem(key, selectedAd.id); } catch (error) { console.warn('Could not save worldwide ad rotation:', error); }
  return selectedAd;
}
