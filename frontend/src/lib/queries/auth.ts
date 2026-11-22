import { DevicePlatform, login, syncDeviceAfterLogin } from "@/api/auth";
import { fetchDeviceToken } from "@/functions/allowNotifications";
import { useMutation } from "@tanstack/react-query";
import { signInWithCustomToken } from "firebase/auth";
import { Platform } from "react-native";
import Toast from "react-native-toast-message";
import { auth } from "../../firebase";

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
        console.log(fcmToken);
        if (Platform.OS === "ios" || Platform.OS === "android") {
          await syncDeviceAfterLogin(idToken, {
            fcmToken,
            platform: Platform.OS,
          });
        }
      } catch (e) {
        console.log("device sync failed", e);
      }
      return user;
    },
  });
}

export function useLogout() {
  // const fcm = await fetchDeviceToken();
  // if (fcm) await apiFetch(/* your existing unregister-device route */);
  // await signOut(auth);
  // queryClient.clear();
}
