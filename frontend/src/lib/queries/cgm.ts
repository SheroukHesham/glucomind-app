import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { cgmKeys } from "./keys";
import {
  connectSensor,
  fetchStats24H,
  getLast24HReadings,
  getUserSensor,
} from "@/api/cgm";
import Toast from "react-native-toast-message";
import { AgpOptions, downloadAGPReport, openPdf } from "@/services/agpReport";
import { Reading } from "@/types";
import { WINDOW_MS } from "@/functions";
import { mergeReadings } from "@/functions";
import { apiFetch } from "@/api/client";
import { API } from "@/config/api";

export function useGetSensor(userId: string) {
  return useQuery({
    queryKey: cgmKeys.getSensor(userId),
    queryFn: () => getUserSensor(userId),
    enabled: !!userId,
  });
}

export function useGetPast24hStats(userId: string) {
  return useQuery({
    queryKey: cgmKeys.getStatus24H(userId),
    queryFn: () => fetchStats24H(userId),
    enabled: !!userId,
  });
}

export function useConnectSensor(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      return await connectSensor();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["cgm", "getSensor", userId] });
      Toast.show({ type: "success", text1: "Sensor Connected Successfully" });
    },
    onError: (error) => {
      Toast.show({
        type: "error",
        text1: "Error Connecting Sensor",
        text2: error.message,
      });
    },
  });
}

export function useGetAGPReport(userId: string) {
  return useMutation({
    mutationFn: async (opts: AgpOptions = {}) => {
      const uri = await downloadAGPReport(userId, opts);
      try {
        await openPdf(uri);
      } catch (e: any) {
        // The file is saved even if opening failed; tell the user rather than failing the download
        Toast.show({
          type: "info",
          text1: "Report saved",
          text2:
            "Couldn't open it automatically: " +
            (e?.message ?? "no PDF viewer found"),
        });
      }
      return uri;
    },
    onSuccess: () => {
      Toast.show({
        type: "success",
        text1: "AGP Report Downloaded Successfully",
      });
    },
    onError: (error: Error) => {
      Toast.show({
        type: "error",
        text1: "Error Downloading AGP Report",
        text2: error.message,
      });
    },
  });
}

export function useGlucose24h(userId: string) {
  const queryClient = useQueryClient();
  const key = cgmKeys.glucoseKey(userId);

  return useQuery({
    queryKey: key,
    queryFn: async () => {
      const prev = queryClient.getQueryData<Reading[]>(key) ?? [];
      const last = prev.length
        ? Date.parse(prev[prev.length - 1].timestamp)
        : 0;
      const from = new Date(
        Math.max(last, Date.now() - WINDOW_MS),
      ).toISOString();

      const readings = await getLast24HReadings(from);
      // Merge with whatever the websocket added while this request was in flight
      const current = queryClient.getQueryData<Reading[]>(key) ?? prev;
      return mergeReadings(current, readings);
    },
    staleTime: Infinity, // the websocket keeps it fresh; no background refetching
    gcTime: WINDOW_MS, // keep cached while the user navigates around
    refetchOnWindowFocus: false,
    refetchOnReconnect: false, // handled explicitly below
  });
}
