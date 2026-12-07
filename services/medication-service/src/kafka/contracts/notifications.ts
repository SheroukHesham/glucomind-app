// CANONICAL COPY: edit only in libs/event-contracts/.
// overwritten by scripts/sync-contracts.sh.
//
// One topic, key = recipientUserId (so one user's notifications are consumed in order).
//
//   medication-service | emergency-service | user-service | ...  -> notification-requested
//   notification-service: stores it in the user's inbox, pushes it live (WebSocket) and to the phone (FCM)
//
// Producers describe WHAT happened and to WHOM. They never talk to FCM or a socket themselves.

export const NOTIFICATION_TYPES = [
  "medication-reminder",
  "emergency-alert",
  "follower-invitation", // to the invited person
  "follower-accepted", // to the patient who invited
  "follower-declined", // to the patient who invited
  "follower-removed", // to the follower: the patient removed them
  "follower-left", // to the patient: the follower unfollowed
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface NotificationRequest {
  /**
   * Identifies this notification. Publishing the same key for the same recipient twice stores and
   * delivers it once, so retries, redeliveries and replays are safe. Build it from the cause:
   *   `med:<medicationId>:<slot>:<dueAtMs>`   `invite:<invitationId>`   `glucose:<userId>:<readingTs>`
   */
  dedupeKey: string;
  recipientUserId: string;
  type: NotificationType;
  title: string;
  message: string;
  /** Free-form strings the app uses for navigation (invitationId, medicationId, ...). */
  data?: Record<string, string>;
  /** Send a phone push as well as the in-app update. Default true. */
  push?: boolean;
  /** "high" wakes a sleeping phone (alarms, emergencies). Default "normal". */
  priority?: "high" | "normal";
}

export interface NotificationRequestedEvent extends NotificationRequest {
  kind: "notification-requested";
  occurredAt: string; // ISO 8601
}

const MAX_TITLE = 120;
const MAX_MESSAGE = 500;
const MAX_KEY = 200;

/** Runtime guard: Kafka messages come from outside, never trust their shape. */
export function isNotificationRequested(
  v: unknown,
): v is NotificationRequestedEvent {
  if (typeof v !== "object" || v === null) return false;
  const e = v as Record<string, unknown>;
  const text = (x: unknown, max: number) =>
    typeof x === "string" && x.trim() !== "" && x.length <= max;

  if (e.kind !== "notification-requested") return false;
  if (!text(e.dedupeKey, MAX_KEY) || !text(e.recipientUserId, 64)) return false;
  if (!(NOTIFICATION_TYPES as readonly string[]).includes(e.type as string))
    return false;
  if (!text(e.title, MAX_TITLE) || !text(e.message, MAX_MESSAGE)) return false;
  if (e.push !== undefined && typeof e.push !== "boolean") return false;
  if (
    e.priority !== undefined &&
    e.priority !== "high" &&
    e.priority !== "normal"
  )
    return false;
  if (e.data !== undefined) {
    if (typeof e.data !== "object" || e.data === null || Array.isArray(e.data))
      return false;
    if (!Object.values(e.data).every((x) => typeof x === "string"))
      return false;
  }
  return true;
}
