import mobileAds, { AdsConsent } from "react-native-google-mobile-ads";
import NetInfo from "@react-native-community/netinfo";

let initialization: Promise<boolean> | null = null;
let adsReady = false;
let networkUnsubscribe: (() => void) | null = null;
const readinessListeners = new Set<(ready: boolean) => void>();

function publishReadiness(ready: boolean) {
  adsReady = ready;
  readinessListeners.forEach(listener => listener(ready));
}

function ensureNetworkRecovery() {
  if (networkUnsubscribe) return;
  networkUnsubscribe = NetInfo.addEventListener(state => {
    if (state.isInternetReachable === true && !adsReady && !initialization) {
      console.info("Internet connection restored; retrying AdMob consent and SDK initialization.");
      void initializeAdMobForUserConsent();
    }
  });
}

export function subscribeToAdMobReadiness(listener: (ready: boolean) => void) {
  readinessListeners.add(listener);
  listener(adsReady);
  return () => readinessListeners.delete(listener);
}

// Refresh UMP consent on launch. If refresh fails, use the previously stored
// consent state. A failed attempt is cleared so connectivity recovery can retry.
export async function initializeAdMobForUserConsent(): Promise<boolean> {
  ensureNetworkRecovery();
  if (adsReady) return true;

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
          publishReadiness(false);
          return false;
        }

        await mobileAds().initialize();
        console.info("Google Mobile Ads SDK initialized; ad requests are permitted.");
        publishReadiness(true);
        return true;
      } catch (error) {
        console.warn("AdMob consent status or SDK initialization failed:", error);
        publishReadiness(false);
        return false;
      }
    })();
  }

  const ready = await initialization;
  if (!ready) initialization = null;
  return ready;
}
