import React, { useEffect, useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import {
  BannerAd,
  BannerAdSize,
  TestIds,
} from "react-native-google-mobile-ads";
import { initializeAdMobForUserConsent } from "../ads/initializeAdMob";

type Props = {
  enabled: boolean;
};

const RETRY_DELAY_MS = 30_000;

export default function AdBanner({ enabled }: Props) {
  const [consentReady, setConsentReady] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!enabled || Platform.OS === "web") {
      setConsentReady(false);
      return;
    }

    let mounted = true;
    const initializeAds = async () => {
      const ready = await initializeAdMobForUserConsent();
      if (mounted) {
        setConsentReady(ready);
        if (!ready) console.warn("Banner ad paused because AdMob is not ready or consent does not permit requests.");
      }
    };

    void initializeAds();

    return () => {
      mounted = false;
      if (retryTimer.current) clearTimeout(retryTimer.current);
      retryTimer.current = null;
      setConsentReady(false);
    };
  }, [enabled]);

  useEffect(() => () => {
    if (retryTimer.current) clearTimeout(retryTimer.current);
  }, []);

  if (!enabled || !consentReady) return null;

  const configuredUnitId = Platform.OS === "ios"
    ? process.env.EXPO_PUBLIC_ADMOB_IOS_BANNER_ID || "ca-app-pub-1622329571366129/8077566372"
    : process.env.EXPO_PUBLIC_ADMOB_ANDROID_BANNER_ID || "ca-app-pub-1622329571366129/9043163685";
  const adUnitId = configuredUnitId || (__DEV__ ? TestIds.BANNER : null);

  if (!adUnitId) {
    console.warn("No AdMob banner unit ID is configured for this platform.");
    return null;
  }

  return (
    <View style={styles.container}>
      <BannerAd
        key={reloadKey}
        unitId={adUnitId}
        size={BannerAdSize.BANNER}
        onAdLoaded={() => {
          if (retryTimer.current) clearTimeout(retryTimer.current);
          retryTimer.current = null;
          console.info("AdMob banner loaded.");
        }}
        onAdFailedToLoad={error => {
          console.warn("Banner ad failed to load; retrying in 30 seconds:", error);
          if (retryTimer.current) clearTimeout(retryTimer.current);
          retryTimer.current = setTimeout(() => setReloadKey(value => value + 1), RETRY_DELAY_MS);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 18,
    minHeight: 50,
  },
});
