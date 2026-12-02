import {
  login,
  registerAndSignIn,
  syncDeviceAfterLogin,
  unregisterDevice,
} from "@/api/auth";
import { fetchDeviceToken } from "@/functions/allowNotifications";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { signInWithCustomToken, signOut } from "firebase/auth";
import { Platform } from "react-native";
import { auth } from "../../firebase";
import { IRegistrationData } from "@/interfaces";
import Toast from "react-native-toast-message";
import { router } from "expo-router";

export function userRegistration() {
  return useMutation({
    mutationFn: async (data: {
      payload: IRegistrationData;
      signal?: AbortSignal;
    }) => {
      await registerAndSignIn(data.payload, data.signal);
    },
    onSuccess: () => {
      router.push("/(tabs)");
    },
    onError: (error) => {
      Toast.show({ text1: "Error Registering", text2: error.message });
    },
  });
}

export function useLogin() {
  return useMutation({
    mutationFn: async ({
      email,
      password,
    }: {
      email: string;
      password: string;
    }) => {
      const { firebaseToken, user } = await login(email, password);
      await signInWithCustomToken(auth, firebaseToken);

      // Never let a push problem block login.
      try {
        const idToken = await auth.currentUser!.getIdToken();
        const fcmToken = await fetchDeviceToken();
        if (Platform.OS === "ios" || Platform.OS === "android") {
          await syncDeviceAfterLogin(idToken, {
            fcmToken,
            platform: Platform.OS,
          });
        }
        console.log(fcmToken);
      } catch (e) {
        console.log("device sync failed", e);
      }
      return user;
    },
    // onSuccess: () => {
    //   router.push("/(tabs)");
    // },
  });
}

export function useLogout() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () => {
      const idToken = await auth.currentUser?.getIdToken();

      if (!idToken) {
        throw new Error("No authenticated user found.");
      }

      const fcm = await fetchDeviceToken();

      if (fcm) {
        await unregisterDevice(idToken, fcm);
      }

      await signOut(auth);
    },

    onSuccess: () => {
      queryClient.clear();
    },

    onError: (error) => {
      console.error("Error signing out:", error);
    },
  });
}
