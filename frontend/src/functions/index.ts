import { ThemeColors } from "@/lib/theme";
import { Reading } from "@/types";
import type { QueryClient } from "@tanstack/react-query";

interface MedicationTimeResult {
  formattedTime: string;
  active: boolean;
}

export function formatMedicationTime(
  time: string,
  now: Date = new Date(),
): MedicationTimeResult {
  const [hours, minutes] = time.split(":").map(Number);

  // Validate HH:mm
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new Error(`Invalid medication time: ${time}`);
  }

  const medicationDate = new Date(now);
  medicationDate.setHours(hours, minutes, 0, 0);

  const formattedTime = medicationDate
    .toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })
    .toLowerCase();

  return {
    formattedTime,
    active: now >= medicationDate,
  };
}

export function timeStringToDate(time: string): Date {
  const [hours, minutes] = time.split(":").map(Number);

  const date = new Date();
  date.setHours(hours, minutes, 0, 0);

  return date;
}

export function dateToTimeString(date: Date): string {
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");

  return `${hours}:${minutes}`;
}

export const daysMap: Record<number, string> = {
  0: "Sunday",
  1: "Monday",
  2: "Tuesday",
  3: "Wednesday",
  4: "Thursday",
  5: "Friday",
  6: "Saturday",
};

export const formatCalendarDate = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
};

export const glucoseColor = (
  glucoseLevel: number,
  colors: ThemeColors,
): string => {
  if (glucoseLevel >= 80 && glucoseLevel <= 140) {
    return colors.primary;
  }
  if (
    (glucoseLevel >= 70 && glucoseLevel < 80) ||
    (glucoseLevel > 140 && glucoseLevel <= 180)
  ) {
    return colors.secondary;
  }
  return colors.destructive;
};
export const glucoseGradient = (
  glucoseLevel: number,
  colors: ThemeColors,
): { color1: string; color2: string; color3: string } => {
  if (glucoseLevel >= 80 && glucoseLevel <= 140) {
    return { color1: "#3AB119", color2: "#31b44b", color3: "#202f1c" };
  }
  if (
    (glucoseLevel >= 70 && glucoseLevel < 80) ||
    (glucoseLevel > 140 && glucoseLevel <= 180)
  ) {
    return { color1: "#f2bf05", color2: "#fad44d", color3: "#f2dc8d" };
  }
  return { color1: "#fc2323", color2: "#ff6b6b", color3: "#faacac" };
};

export const WINDOW_MS = 24 * 60 * 60 * 1000;
export const GAP_MS = 7 * 60 * 1000; // 5 min cadence + tolerance

export function mergeReadings(prev: Reading[], incoming: Reading[]): Reading[] {
  const cutoff = Date.now() - WINDOW_MS;
  const byTime = new Map<number, Reading>();
  for (const r of [...prev, ...incoming])
    byTime.set(Date.parse(r.timestamp), r);
  return [...byTime.entries()]
    .filter(([t]) => t >= cutoff)
    .sort((a, b) => a[0] - b[0])
    .map(([, r]) => r);
}

/** Appends one live reading to the 24h cache. Returns true if a gap was detected. */
export function appendToCache(
  queryClient: QueryClient,
  key: readonly unknown[],
  userId: string,
  r: { glucoseLevel: number; timestamp?: string | number | Date },
): boolean {
  const prev = queryClient.getQueryData<Reading[]>(key);
  if (!prev) return false; // chart not loaded yet: its first fetch will include this reading

  const t = r.timestamp ? new Date(r.timestamp).getTime() : Date.now();
  const iso = new Date(t).toISOString();
  const last = prev.length ? Date.parse(prev[prev.length - 1].timestamp) : 0;

  queryClient.setQueryData<Reading[]>(
    key,
    mergeReadings(prev, [
      { _id: `${userId}:${t}`, glucoseLevel: r.glucoseLevel, timestamp: iso },
    ]),
  );
  return last > 0 && t - last > GAP_MS;
}
