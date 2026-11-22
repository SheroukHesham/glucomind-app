import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { onAuthStateChanged, User } from "firebase/auth";
import { auth } from "@/firebase";
import {
  fetchDeviceToken,
  isExpoGo,
  onFcmTokenRefresh,
  onForegroundMessage,
} from "@/functions/allowNotifications";
import { DevicePlatform, syncDeviceAfterLogin } from "@/api/auth";

/** undefined = still restoring the session, null = signed out, User = signed in. */
export function useAuthBootstrap(): User | null | undefined {
  const [user, setUser] = useState<User | null | undefined>(undefined);

  useEffect(() => onAuthStateChanged(auth, setUser), []);

  useEffect(() => {
    if (!user) return;

    const sync = async () => {
      try {
        const idToken = await user.getIdToken();
        const fcmToken = await fetchDeviceToken(); // null in Expo Go
        await syncDeviceAfterLogin(idToken, {
          fcmToken,
          platform: Platform.OS as DevicePlatform,
        });
      } catch (e) {
        console.log("device sync failed", e);
      }
    };

    sync();
    return onFcmTokenRefresh(sync); // no-op in Expo Go
  }, [user]);

  useEffect(() => {
    if (!user || isExpoGo) return;
    const Notifications = require("expo-notifications");

    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });

    return onForegroundMessage(async (message) => {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: message.notification?.title ?? "Medication Reminder",
          body: message.notification?.body ?? "",
          data: message.data,
        },
        trigger: null, // show immediately
      });
    });
  }, [user]);

  return user;
}
