// import { auth } from "../../firebase";
import { auth } from "../firebase";
import { API } from "../config/api";
import { apiFetch } from "./client";
import { IRegistrationData } from "@/interfaces";

export interface LoginResult {
  accessToken: string;
  user: { id: string; name: string; email: string };
  firebaseToken: string;
}

interface RegisterResponse {
  registrationId: string;
}

interface RegistrationStatusResponse {
  status: "pending" | "complete" | "failed";
  error?: string;
}

export type DevicePlatform = "android" | "ios" | "web";

export function login(email: string, password: string): Promise<LoginResult> {
  return apiFetch<LoginResult>(`${API.user}/login`, {
    method: "POST",
    body: { email, password },
  });
}

export async function registerAndSignIn(
  payload: IRegistrationData,
  signal?: AbortSignal,
) {
  const { registrationId } = await apiFetch<RegisterResponse>(
    `${API.user}/register`,
    {
      method: "POST",
      body: payload,
    },
  );

  const deadline = Date.now() + 5 * 60_000; // Ollama can be slow: be generous
  let delay = 1500;
  while (Date.now() < deadline) {
    if (signal?.aborted) throw new Error("cancelled");
    const { status, error } = await apiFetch<RegistrationStatusResponse>(
      `${API.user}/register/${registrationId}/status`,
    );
    if (status === "failed") throw new Error(error ?? "Registration failed");
    if (status === "complete") {
      // same call the login screen makes: sets the Firebase session and registers the FCM token
      return login(payload.auth.email, payload.auth.password);
    }
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(delay * 1.3, 5000);
  }
  throw new Error("timeout");
}

/**
 * Call right after login AND on every app start / FCM token refresh. Both calls are idempotent.
 *  - timezone: reminders and the 3:00 AM meal plan are scheduled in the user's local time
 *  - fcmToken: the emergency and medication services keep their own copy to send push notifications
 */
export async function syncDeviceAfterLogin(
  token: string,
  device: {
    fcmToken: string | null;
    platform: DevicePlatform;
    deviceId?: string;
  },
): Promise<void> {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const authToken = token ?? (await auth.currentUser?.getIdToken());
  await apiFetch(`${API.user}/users/me/settings`, {
    method: "PUT",
    token: authToken,
    body: { timezone },
  });

  if (device.fcmToken) {
    await apiFetch(`${API.user}/devices/token`, {
      method: "PUT",
      token: authToken,
      body: {
        fcmToken: device.fcmToken,
        platform: device.platform,
        deviceId: device.deviceId,
      },
    });
  }
}

/** Call on logout, before discarding the access token. */
export async function unregisterDevice(
  token: string,
  fcmToken: string,
): Promise<void> {
  const authToken = token ?? (await auth.currentUser?.getIdToken());
  return apiFetch(`${API.user}/logout`, {
    method: "POST",
    token: authToken,
    body: { fcmToken },
  });
}
