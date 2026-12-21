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

const COOLDOWN_MS = 90 * 1000;
const RETRY_DELAY_MS = 30_000;
const ACTIONS_PER_INTERSTITIAL = 6;
const ANDROID_INTERSTITIAL_ID = "ca-app-pub-1622329571366129/5309153996";
const IOS_INTERSTITIAL_ID = "ca-app-pub-1622329571366129/4100014107";

export default function AdInterstitial({ enabled, safeToShow, trigger }: Props) {
  const safeToShowRef = useRef(safeToShow);
  const adRef = useRef<InterstitialAd | null>(null);
  const loadedRef = useRef(false);
  const showingRef = useRef(false);
  const pendingTapRef = useRef(false);
  const actionsSinceLastAdRef = useRef(0);
  const lastShownAtRef = useRef(0);
  const appActiveRef = useRef(AppState.currentState === "active");
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cooldownTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    safeToShowRef.current = safeToShow;
  }, [safeToShow]);

  useEffect(() => {
    if (!enabled || Platform.OS === "web") return;

    let mounted = true;
    let removeLoaded = () => {};
    let removeClosed = () => {};
    let removeError = () => {};

    const showIfEligible = () => {
      const ad = adRef.current;
      if (
        !mounted ||
        !ad ||
        !loadedRef.current ||
        showingRef.current ||
        !appActiveRef.current ||
        !safeToShowRef.current ||
        !pendingTapRef.current ||
        actionsSinceLastAdRef.current < ACTIONS_PER_INTERSTITIAL
      ) return;

      const cooldownRemaining = COOLDOWN_MS - (Date.now() - lastShownAtRef.current);
      if (cooldownRemaining > 0) {
        if (cooldownTimer.current) clearTimeout(cooldownTimer.current);
        cooldownTimer.current = setTimeout(() => {
          cooldownTimer.current = null;
          showIfEligible();
        }, cooldownRemaining);
        return;
      }

      pendingTapRef.current = false;
      actionsSinceLastAdRef.current = 0;
      showingRef.current = true;
      lastShownAtRef.current = Date.now();

      ad.show().catch(error => {
        console.warn("Interstitial ad could not be shown:", error);
        showingRef.current = false;
        loadedRef.current = false;
        pendingTapRef.current = true;
        actionsSinceLastAdRef.current = ACTIONS_PER_INTERSTITIAL;
        lastShownAtRef.current = 0;
        ad.load();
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
        showIfEligible();
      });
      removeClosed = ad.addAdEventListener(AdEventType.CLOSED, () => {
        console.info("AdMob interstitial closed; requesting the next ad.");
        showingRef.current = false;
        loadedRef.current = false;
        if (mounted) ad.load();
      });
      removeError = ad.addAdEventListener(AdEventType.ERROR, error => {
        console.warn("AdMob interstitial load/show error:", error);
        loadedRef.current = false;
        showingRef.current = false;
        if (retryTimer.current) clearTimeout(retryTimer.current);
        retryTimer.current = setTimeout(() => {
          if (mounted) ad.load();
        }, RETRY_DELAY_MS);
      });
      console.info("Requesting AdMob interstitial.");
      ad.load();
    };

    const unsubscribeReadiness = subscribeToAdMobReadiness(ready => {
      if (ready) createInterstitial();
    });

    void initializeAdMobForUserConsent().then(ready => {
      if (ready) createInterstitial();
      else if (mounted) console.warn("Interstitial ad waiting for consent or network recovery.");
    });

    const appStateSubscription = AppState.addEventListener("change", state => {
      appActiveRef.current = state === "active";
      if (appActiveRef.current) showIfEligible();
    });

    return () => {
      mounted = false;
      unsubscribeReadiness();
      appStateSubscription.remove();
      removeLoaded();
      removeClosed();
      removeError();
      if (retryTimer.current) clearTimeout(retryTimer.current);
      if (cooldownTimer.current) clearTimeout(cooldownTimer.current);
      retryTimer.current = null;
      cooldownTimer.current = null;
      adRef.current = null;
      loadedRef.current = false;
      pendingTapRef.current = false;
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled || Platform.OS === "web" || trigger === 0) return;

    actionsSinceLastAdRef.current += 1;
    if (actionsSinceLastAdRef.current >= ACTIONS_PER_INTERSTITIAL) {
      pendingTapRef.current = true;
      console.info(
        "Interstitial queued after",
        actionsSinceLastAdRef.current,
        "user actions."
      );
    }
  }, [enabled, trigger]);

  // Re-check eligibility whenever a request is queued or the ad becomes ready.
  useEffect(() => {
    if (!enabled || Platform.OS === "web") return;
    if (pendingTapRef.current && loadedRef.current) {
      const ad = adRef.current;
      if (ad && !showingRef.current && appActiveRef.current && safeToShowRef.current) {
        const cooldownRemaining = COOLDOWN_MS - (Date.now() - lastShownAtRef.current);
        if (cooldownRemaining <= 0) {
          pendingTapRef.current = false;
          actionsSinceLastAdRef.current = 0;
          showingRef.current = true;
          lastShownAtRef.current = Date.now();
          ad.show().catch(error => {
            console.warn("Interstitial ad could not be shown:", error);
            showingRef.current = false;
            loadedRef.current = false;
            pendingTapRef.current = true;
            actionsSinceLastAdRef.current = ACTIONS_PER_INTERSTITIAL;
            lastShownAtRef.current = 0;
            ad.load();
          });
        }
      }
    }
  }, [enabled, trigger]);

  return null;
}
