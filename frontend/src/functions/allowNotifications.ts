import Constants, { ExecutionEnvironment } from "expo-constants";
import {
  PermissionsAndroid,
  Platform,
  TurboModuleRegistry,
} from "react-native";

export const isExpoGo =
  Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

// Loaded at most once, and only when the native Firebase module really exists.
let cached: any | null | undefined;
function getMessagingModule(): any | null {
  if (cached !== undefined) return cached;
  cached = null;
  if (isExpoGo) return cached;
  try {
    if (!TurboModuleRegistry.get("NativeRNFBTurboApp")) return cached;
    const m = require("@react-native-firebase/messaging");
    cached = typeof m?.getMessaging === "function" ? m : null;
  } catch (e) {
    console.log("Native Firebase messaging unavailable", e);
    cached = null;
  }
  return cached;
}

export async function fetchDeviceToken(): Promise<string | null> {
  const m = getMessagingModule();
  if (!m) return null; // Expo Go or no native Firebase: nothing to do

  try {
    if (Platform.OS === "android" && Platform.Version >= 33) {
      await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
      );
    }
    const messaging = m.getMessaging();
    const status = await m.requestPermission(messaging);
    if (status === m.AuthorizationStatus.DENIED) return null;
    return await m.getToken(messaging);
  } catch (e) {
    console.log("FCM token unavailable", e);
    return null;
  }
}

export function onFcmTokenRefresh(cb: () => void): () => void {
  const m = getMessagingModule();
  if (!m) return () => {};
  try {
    return m.onTokenRefresh(m.getMessaging(), cb);
  } catch (e) {
    console.log("FCM token refresh listener failed", e);
    return () => {};
  }
}

export function onForegroundMessage(cb: (message: any) => void): () => void {
  const m = getMessagingModule();
  if (!m) return () => {};
  try {
    return m.onMessage(m.getMessaging(), cb);
  } catch (e) {
    console.log("foreground listener failed", e);
    return () => {};
  }
}
