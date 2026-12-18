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
};

const WORKER = 'https://danat-media-worker.danatstores.workers.dev';
const APP_ID = 'danat-build';
const lastShownKey = (countryCode: string) => `directCountryAds:lastShown:${countryCode}`;

export async function getActiveCountryAd(countryCode: string): Promise<DirectCountryAd | null> {
  const allowedCountries = ['LB', 'AE', 'SA', 'QA', 'KW', 'OM', 'BH', 'EG', 'IQ'];
  if (!allowedCountries.includes(countryCode)) return null;

  const response = await fetch(
    `${WORKER}/v1/${APP_ID}/campaigns?country=${encodeURIComponent(countryCode)}`,
    { headers: { Accept: 'application/json' } },
  );
  if (!response.ok) {
    throw new Error(`Sponsored ads service returned HTTP ${response.status}`);
  }

  const result = await response.json();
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
      /^https:\/\//i.test(ad.clickUrl) &&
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
