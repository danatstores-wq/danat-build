import mobileAds, { AdsConsent } from "react-native-google-mobile-ads";

let initialization: Promise<boolean> | null = null;

// Refresh UMP consent on launch. If the refresh/form call fails, still check
// the previously stored consent state: UMP may already permit ad requests.
export async function initializeAdMobForUserConsent(): Promise<boolean> {
  if (!initialization) {
    initialization = (async () => {
      try {
        try {
          await AdsConsent.gatherConsent();
        } catch (error) {
          console.warn("AdMob consent refresh failed; checking saved consent:", error);
        }

        const consentInfo = await AdsConsent.getConsentInfo();
        if (!consentInfo.canRequestAds) {
          console.warn("AdMob requests are not permitted by the current consent state.");
          return false;
        }

        await mobileAds().initialize();
        console.info("Google Mobile Ads SDK initialized; ad requests are permitted.");
        return true;
      } catch (error) {
        console.warn("AdMob consent status or SDK initialization failed:", error);
        return false;
      }
    })();
  }

  const ready = await initialization;
  if (!ready) initialization = null;
  return ready;
}
