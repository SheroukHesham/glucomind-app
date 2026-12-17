import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { CGM_STREAM_URL, fetchCurrentReading } from "@/api/cgm";
import {
  CgmStreamClient,
  CloseInfo,
  GlucoseReading,
  StreamStatus,
  newest,
} from "@/api/cgmStream";
import { getFreshToken } from "@/auth/token";
import { cgmKeys } from "@/lib/queries/keys";
import { useQueryClient } from "@tanstack/react-query";
import { appendToCache } from "@/functions";

const log = (...args: unknown[]) => {
  if (__DEV__) console.log("[live]", ...args);
};

/**
 * Live glucose for the logged-in user.
 *   1. REST snapshot  -> the screen shows the last stored value immediately
 *   2. WebSocket      -> a new { glucoseLevel, trend } arrives the moment a sensor reading is saved
 * After every (re)connect the snapshot is fetched again, so nothing is lost while offline.
 * The stream is closed while the app is in the background (push notifications cover that case).
 *
 * status:     idle | connecting | live | reconnecting | unauthorized
 *             "unauthorized" = the access token was rejected or expired: send the user back to login.
 * lastClose:  why the last connection closed. 1006 = the connection could not be established
 *             (gateway / server problem), 4401 = token rejected, 4429 = too many open sessions.
 *
 * In development the hook prints "[live] ..." lines that show exactly where it stops.
 */

export function useLiveGlucose(userId: string | null) {
  const [reading, setReading] = useState<GlucoseReading | null>(null);
  const [status, setStatus] = useState<StreamStatus>("idle");
  const [lastClose, setLastClose] = useState<CloseInfo | null>(null);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!userId) return;
    const key = cgmKeys.glucoseKey(userId);
    let cancelled = false;

    const refill = () => {
      if (queryClient.getQueryData(key))
        queryClient.invalidateQueries({ queryKey: key });
    };

    const loadSnapshot = async () => {
      try {
        const token = await getFreshToken();
        console.log(token);
        if (!token) return;
        const snapshot = await fetchCurrentReading(userId);
        if (!cancelled && snapshot) {
          setReading((c) => newest(c, snapshot));
          appendToCache(queryClient, key, userId, snapshot);
        }
      } catch (error) {
        log("snapshot request failed:", error);
      }
    };

    const client = new CgmStreamClient({
      url: CGM_STREAM_URL,
      getToken: getFreshToken,
      onReading: (next) => {
        setReading((current) => newest(current, next));
        if (appendToCache(queryClient, key, userId, next)) refill();
      },
      onStatus: (next) => {
        log("status ->", next);
        setStatus(next);
      },
      onConnected: () => {
        void loadSnapshot();
        refill();
      },
      onClose: (info) => {
        log("connection closed: code", info.code, info.reason || "(no reason)");
        setLastClose(info);
      },
    });

    void loadSnapshot();
    // only "background" pauses the stream; iOS reports "inactive"/"unknown" during normal transitions
    if (AppState.currentState !== "background") client.start();

    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") client.start();
      else if (state === "background") client.stop();
    });

    return () => {
      cancelled = true;
      subscription.remove();
      client.stop();
    };
  }, [userId, queryClient]);

  return { reading, status, lastClose };
}
