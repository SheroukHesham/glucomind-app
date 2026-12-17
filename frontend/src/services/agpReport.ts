// SDK 54+: the callback-style API (downloadAsync etc.) lives in the /legacy entry.
// On SDK 53 or older, import from "expo-file-system" instead.
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import * as IntentLauncher from "expo-intent-launcher";
import { Platform } from "react-native";
import { API } from "../config/api"; // ADAPT
import { getFreshToken } from "@/auth/token";

export type AgpOptions = {
  days?: number;
  endDate?: string;
  profile?: string;
  patientName?: string;
};

const PDF_MIME = "application/pdf";

function filenameFromHeaders(
  headers: Record<string, string>,
  fallback: string,
): string {
  const entry = Object.entries(headers).find(
    ([k]) => k.toLowerCase() === "content-disposition",
  );
  const match = entry?.[1]?.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  const raw = match ? decodeURIComponent(match[1]) : fallback;
  // keep it filesystem-safe
  return raw.replace(/[^\w.\- ]+/g, "_");
}

/** Downloads the report into app storage and returns the local file URI. */
export async function downloadAGPReport(
  userId: string,
  opts: AgpOptions = {},
): Promise<string> {
  const token = await getFreshToken();
  if (!token) throw new Error("You are not signed in");

  const params = new URLSearchParams();
  Object.entries(opts).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") params.append(k, String(v));
  });
  const qs = params.toString() ? `?${params.toString()}` : "";
  const url = `${API.cgm}/cgm/agp-report/${encodeURIComponent(userId)}${qs}`;

  const tmpUri = `${FileSystem.cacheDirectory}agp-${Date.now()}.tmp`;
  const res = await FileSystem.downloadAsync(url, tmpUri, {
    headers: { Authorization: `Bearer ${token}` }, // ADAPT if you use a different auth scheme
  });

  // downloadAsync does NOT throw on 4xx/5xx: the error JSON gets written to the file.
  if (res.status !== 200) {
    let message = `Failed to generate AGP report (${res.status})`;
    try {
      const body = JSON.parse(await FileSystem.readAsStringAsync(tmpUri));
      if (body?.error) message = body.error; // e.g. INSUFFICIENT_DATA message from the 422
    } catch {
      /* body was not JSON */
    }
    await FileSystem.deleteAsync(tmpUri, { idempotent: true });
    throw new Error(message);
  }

  const filename = filenameFromHeaders(
    res.headers ?? {},
    `AGP-Report-${new Date().toISOString().slice(0, 10)}.pdf`,
  );
  const finalUri = `${FileSystem.documentDirectory}${filename}`;
  await FileSystem.deleteAsync(finalUri, { idempotent: true });
  await FileSystem.moveAsync({ from: tmpUri, to: finalUri });
  return finalUri;
}

/** Opens the PDF in the device's viewer. */
export async function openPdf(uri: string): Promise<void> {
  if (Platform.OS === "android") {
    try {
      const contentUri = await FileSystem.getContentUriAsync(uri); // FileProvider URI
      await IntentLauncher.startActivityAsync("android.intent.action.VIEW", {
        data: contentUri,
        flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
        type: PDF_MIME,
      });
      return;
    } catch {
      // No PDF viewer installed: fall through to the share sheet
    }
  }
  // iOS: shows the share sheet with a PDF preview, "Save to Files", "Open in..." etc.
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: PDF_MIME, UTI: "com.adobe.pdf" });
  } else {
    throw new Error("No app available to open the PDF");
  }
}
