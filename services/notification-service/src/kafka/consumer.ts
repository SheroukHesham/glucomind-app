import { Kafka } from "kafkajs";
import { storeNotification, unreadCount } from "../inbox";
import { sendPush } from "../push/fcm";
import { sendToUser } from "../ws/hub";
import {
  isNotificationRequested,
  NotificationType,
  type NotificationRequestedEvent,
} from "./contracts/notifications";
import { TOPICS } from "./contracts/topics";
import { markDelivered, wasDelivered } from "../deliveries";

const kafka = new Kafka({
  clientId: "notification-service",
  brokers: [process.env.KAFKA_BROKER ?? "kafka:9092"],
});
const consumer = kafka.consumer({ groupId: "notification-service" });

const PUSH_ONLY_TYPES: ReadonlySet<NotificationType> =
  new Set<NotificationType>(["emergency-alert", "medication-reminder"]);

/** An alarm that arrives long after its moment (outage, replay) is worse than none. */
const PUSH_ONLY_MAX_AGE_MS = 15 * 60_000;

async function handlePushOnly(
  event: NotificationRequestedEvent,
): Promise<void> {
  if (event.push === false) return;

  const ageMs = Date.now() - Date.parse(event.occurredAt);
  if (ageMs > PUSH_ONLY_MAX_AGE_MS) {
    console.warn(
      `[notifications] dropped stale ${event.type} (${Math.round(ageMs / 60_000)} min old)`,
    );
    return;
  }
  if (await wasDelivered(event.recipientUserId, event.dedupeKey)) return;

  const devices = await sendPush(
    event.recipientUserId,
    { title: event.title, body: event.message },
    { ...event.data, type: event.type },
    event.priority ?? "high",
  );
  console.log(
    `[notifications] ${event.type} -> ${event.recipientUserId}: ${devices} device(s)`,
  );
  await markDelivered(event.recipientUserId, event.dedupeKey);
}

async function handleInbox(event: NotificationRequestedEvent): Promise<void> {
  const stored = await storeNotification({
    recipientUserId: event.recipientUserId,
    dedupeKey: event.dedupeKey,
    type: event.type,
    title: event.title,
    message: event.message,
    data: event.data,
  });
  if (!stored) return; // already handled: do not notify twice

  try {
    sendToUser(event.recipientUserId, {
      type: "notification",
      notification: stored,
      unreadCount: await unreadCount(event.recipientUserId),
    });
  } catch (err) {
    console.error(
      `[notifications] live delivery to ${event.recipientUserId} failed:`,
      err,
    );
  }

  if (event.push === false) return;
  try {
    await sendPush(
      event.recipientUserId,
      { title: event.title, body: event.message },
      { ...event.data, type: event.type, notificationId: stored.id },
      event.priority ?? "normal",
    );
  } catch (err) {
    console.error(
      `[notifications] push to ${event.recipientUserId} failed:`,
      err,
    );
  }
}

export async function handleNotificationRequested(
  event: NotificationRequestedEvent,
): Promise<void> {
  if (PUSH_ONLY_TYPES.has(event.type)) return handlePushOnly(event);
  return handleInbox(event);
}

export async function startNotificationConsumer(): Promise<void> {
  await consumer.connect();
  // fromBeginning: false, as in the registration consumers: a new group must not replay history.
  await consumer.subscribe({
    topic: TOPICS.NOTIFICATIONS,
    fromBeginning: false,
  });

  await consumer.run({
    eachMessage: async ({ message }) => {
      if (!message.value) return;

      let event: unknown;
      try {
        event = JSON.parse(message.value.toString());
      } catch {
        return; // not JSON: skip it
      }
      if (!isNotificationRequested(event)) {
        console.warn("[notifications] dropped a malformed event");
        return;
      }
      await handleNotificationRequested(event);
    },
  });
}
