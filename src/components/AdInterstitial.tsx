import { useEffect, useRef } from "react";
import { AppState, Platform } from "react-native";
import {
  AdEventType,
  InterstitialAd,
} from "react-native-google-mobile-ads";
import {
  initializeAdMobForUserConsent,
  subscribeToAdMobReadiness,
} from "../ads/initializeAdMob";

type Props = {
  enabled: boolean;
  safeToShow: boolean;
  trigger: number;
};

const COOLDOWN_MS = 3 * 60 * 1000;
const RETRY_DELAY_MS = 30_000;
const ANDROID_INTERSTITIAL_ID = "ca-app-pub-1622329571366129/5309153996";
const IOS_INTERSTITIAL_ID = "ca-app-pub-1622329571366129/4100014107";

export default function AdInterstitial({ enabled, safeToShow, trigger }: Props) {
  const safeToShowRef = useRef(safeToShow);
  const adRef = useRef<InterstitialAd | null>(null);
  const loadedRef = useRef(false);
  const showingRef = useRef(false);
  const pendingClickRef = useRef(false);
  const lastShownAtRef = useRef(0);
  const appActiveRef = useRef(AppState.currentState === "active");
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    safeToShowRef.current = safeToShow;
  }, [safeToShow]);

  useEffect(() => {
    if (!enabled || Platform.OS === "web") return;

    let mounted = true;
    let removeLoaded = () => {};
    let removeClosed = () => {};
    let removeError = () => {};

    const clearRetry = () => {
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    };

    const scheduleReload = (ad: InterstitialAd) => {
      clearRetry();
      retryTimerRef.current = setTimeout(() => {
        retryTimerRef.current = null;
        if (!mounted) return;
        try {
          ad.load();
        } catch (error) {
          console.warn("Interstitial retry failed:", error);
          scheduleReload(ad);
        }
      }, RETRY_DELAY_MS);
    };

    const showForPendingClick = () => {
      const ad = adRef.current;
      if (
        !mounted ||
        !ad ||
        !loadedRef.current ||
        showingRef.current ||
        !appActiveRef.current ||
        !safeToShowRef.current ||
        !pendingClickRef.current
      ) return;

      // A click during the cooldown is ignored. The user must click again
      // after the three-minute period has elapsed.
      if (Date.now() - lastShownAtRef.current < COOLDOWN_MS) {
        pendingClickRef.current = false;
        return;
      }

      pendingClickRef.current = false;
      showingRef.current = true;
      lastShownAtRef.current = Date.now();

      ad.show().catch(error => {
        console.warn("Interstitial ad could not be shown:", error);
        showingRef.current = false;
        loadedRef.current = false;
        // Preserve this click so it can be served when the next ad loads.
        pendingClickRef.current = true;
        lastShownAtRef.current = 0;
        try {
          ad.load();
        } catch (loadError) {
          console.warn("Could not reload interstitial after show failure:", loadError);
          scheduleReload(ad);
        }
      });
    };

    const createInterstitial = () => {
      if (!mounted || adRef.current) return;
      const unitId = Platform.OS === "ios" ? IOS_INTERSTITIAL_ID : ANDROID_INTERSTITIAL_ID;
      console.info("Creating AdMob interstitial for", Platform.OS, "unit", unitId);

      const ad = InterstitialAd.createForAdRequest(unitId);
      adRef.current = ad;

      removeLoaded = ad.addAdEventListener(AdEventType.LOADED, () => {
        loadedRef.current = true;
        console.info("AdMob interstitial loaded and ready.");
        clearRetry();
        showForPendingClick();
      });

      removeClosed = ad.addAdEventListener(AdEventType.CLOSED, () => {
        console.info("Interstitial closed; loading the next ad.");
        showingRef.current = false;
        loadedRef.current = false;
        try {
          ad.load();
        } catch (error) {
          console.warn("Could not request the next interstitial:", error);
          scheduleReload(ad);
        }
      });

      removeError = ad.addAdEventListener(AdEventType.ERROR, error => {
        console.warn("AdMob interstitial load/show error:", error);
        loadedRef.current = false;
        showingRef.current = false;
        scheduleReload(ad);
      });

      try {
        ad.load();
      } catch (error) {
        console.warn("Initial interstitial request failed:", error);
        scheduleReload(ad);
      }
    };

    const unsubscribeReadiness = subscribeToAdMobReadiness(ready => {
      if (ready) createInterstitial();
    });

    void initializeAdMobForUserConsent().then(ready => {
      if (ready) createInterstitial();
      else if (mounted) console.warn("Interstitial waiting for consent or network recovery.");
    });

    const appStateSubscription = AppState.addEventListener("change", state => {
      appActiveRef.current = state === "active";
      if (appActiveRef.current) showForPendingClick();
    });

    return () => {
      mounted = false;
      unsubscribeReadiness();
      appStateSubscription.remove();
      removeLoaded();
      removeClosed();
      removeError();
      clearRetry();
      adRef.current = null;
      loadedRef.current = false;
      showingRef.current = false;
      pendingClickRef.current = false;
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled || Platform.OS === "web" || trigger === 0) return;

    // The first click can show immediately. Clicks during the three-minute
    // cooldown are deliberately not queued for automatic display later.
    if (Date.now() - lastShownAtRef.current < COOLDOWN_MS) {
      console.info("Interstitial click ignored during the three-minute cooldown.");
      return;
    }

    pendingClickRef.current = true;
  }, [enabled, trigger]);

  // Also run when the trigger changes and the ad is already loaded.
  useEffect(() => {
    if (!enabled || Platform.OS === "web" || !pendingClickRef.current) return;
    const ad = adRef.current;
    if (ad && loadedRef.current && !showingRef.current && appActiveRef.current && safeToShowRef.current) {
      if (Date.now() - lastShownAtRef.current >= COOLDOWN_MS) {
        pendingClickRef.current = false;
        showingRef.current = true;
        lastShownAtRef.current = Date.now();
        ad.show().catch(error => {
          console.warn("Interstitial ad could not be shown:", error);
          showingRef.current = false;
          loadedRef.current = false;
          pendingClickRef.current = true;
          lastShownAtRef.current = 0;
          try {
            ad.load();
          } catch (loadError) {
            console.warn("Could not reload interstitial after show failure:", loadError);
          }
        });
      }
    }
  }, [enabled, trigger]);

  return null;
}
