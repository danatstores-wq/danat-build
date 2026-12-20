import mobileAds, { AdsConsent } from "react-native-google-mobile-ads";
import NetInfo from "@react-native-community/netinfo";
import { AppState } from "react-native";

let initialization: Promise<boolean> | null = null;
let adsReady = false;
let networkUnsubscribe: (() => void) | null = null;
let appStateSubscription: ReturnType<typeof AppState.addEventListener> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
const readinessListeners = new Set<(ready: boolean) => void>();
const RETRY_DELAY_MS = 30_000;

function publishReadiness(ready: boolean) {
  adsReady = ready;
  readinessListeners.forEach(listener => listener(ready));
  if (ready && retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function scheduleInitializationRetry() {
  if (adsReady || retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (!adsReady && AppState.currentState === "active") {
      void initializeAdMobForUserConsent();
    }
  }, RETRY_DELAY_MS);
}

function retryWhenEnvironmentRecovers() {
  if (adsReady || initialization) return;
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  if (AppState.currentState === "active") {
    void initializeAdMobForUserConsent();
  }
}

function ensureRecoveryListeners() {
  if (!networkUnsubscribe) {
    networkUnsubscribe = NetInfo.addEventListener(state => {
      if (state.isInternetReachable === true) {
        console.info("Internet is reachable; checking AdMob initialization.");
        retryWhenEnvironmentRecovers();
      }
    });
  }
  if (!appStateSubscription) {
    appStateSubscription = AppState.addEventListener("change", state => {
      if (state === "active") {
        console.info("App became active; checking AdMob initialization.");
        retryWhenEnvironmentRecovers();
      }
    });
  }
}

export function subscribeToAdMobReadiness(listener: (ready: boolean) => void) {
  readinessListeners.add(listener);
  listener(adsReady);
  return () => readinessListeners.delete(listener);
}

// Consent is refreshed before the SDK is initialized. Failed attempts are
// retried on a timer, when connectivity returns, and when the app resumes.
export async function initializeAdMobForUserConsent(): Promise<boolean> {
  ensureRecoveryListeners();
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
        console.info("AdMob consent state:", {
          canRequestAds: consentInfo.canRequestAds,
          status: consentInfo.status,
          isConsentFormAvailable: consentInfo.isConsentFormAvailable,
        });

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
  if (!ready) {
    initialization = null;
    scheduleInitializationRetry();
  }
  return ready;
}
