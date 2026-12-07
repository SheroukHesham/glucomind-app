import { Kafka } from "kafkajs";
import { notifyUser } from "../notifications/notify";
import { createKafka, consumerGroup } from "./client";
import {
  GLUCOSE_EVENTS_TOPIC,
  GlucoseEvent,
  TGlucoseCriticality,
  TGlucoseTrend,
} from "./contracts/glucose-events";
import { getPatientFollowers } from "../models/FollowerRelationship";
import { publishNotification } from "./publishNotification";

const CRITICALITIES: readonly string[] = [
  "slightly_abnormal",
  "high_low",
  "critical",
] satisfies TGlucoseCriticality[];
const TRENDS: readonly string[] = [
  "falling",
  "rising",
  "steady",
] satisfies TGlucoseTrend[];

/** Returns null for malformed messages (skipped, not retried). */
export function parseGlucoseEvent(raw: Buffer | null): GlucoseEvent | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw.toString());
    if (typeof parsed !== "object" || parsed === null) return null;
    const v = parsed as Record<string, unknown>;

    if (typeof v.userId !== "string" || v.userId === "") return null;
    if (typeof v.glucoseLevel !== "number" || !Number.isFinite(v.glucoseLevel))
      return null;

    return {
      userId: v.userId,
      glucoseLevel: v.glucoseLevel,
      trend:
        typeof v.trend === "string" && TRENDS.includes(v.trend)
          ? (v.trend as TGlucoseTrend)
          : undefined,
      criticality:
        typeof v.criticality === "string" &&
        CRITICALITIES.includes(v.criticality)
          ? (v.criticality as TGlucoseCriticality)
          : undefined,
    };
  } catch {
    return null;
  }
}
const kafka = new Kafka({
  clientId: "emergency-service-registration",
  brokers: (process.env.KAFKA_BROKERS ?? "kafka:9092").split(","),
});
const consumer = kafka.consumer({ groupId: GLUCOSE_EVENTS_TOPIC });

export async function startGlucoseEventConsumer(): Promise<void> {
  await consumer.connect();
  await consumer.subscribe({
    topic: GLUCOSE_EVENTS_TOPIC,
    fromBeginning: false,
  });

  await consumer.run({
    eachMessage: async ({ message }) => {
      const payload = JSON.parse(message.value.toString());
      const { userId, glucoseLevel, trend, criticality } = payload;

      if (!userId || !glucoseLevel) {
        console.log(userId, glucoseLevel);
        console.error("Missing required fields in message");
        return;
      }

      // Example: Use criticality to customize notification
      let notificationTitle = "🚨 Blood Glucose Alert";
      let notificationBody = `Your blood glucose level is ${glucoseLevel} mg/dL. Please take action!`;

      if (criticality === "slightly_abnormal") {
        notificationTitle = "⚠️ Glucose Slightly Abnormal";
        notificationBody = `Your glucose is ${glucoseLevel} mg/dL (${trend}). Monitor closely.`;
      } else if (criticality === "high_low") {
        notificationTitle = "❗ Glucose High/Low";
        notificationBody = `Your glucose is ${glucoseLevel} mg/dL (${trend}). Take action if needed.`;
      } else if (criticality === "critical") {
        notificationTitle = "🚨 Critical Glucose Alert";
        notificationBody = `CRITICAL: ${glucoseLevel} mg/dL (${trend}). Seek help immediately!`;
      }

      const followers = await getPatientFollowers(userId);
      for (let follower of followers)
        await publishNotification({
          dedupeKey: `glucose:${userId}:${glucoseLevel.timestamp}:${glucoseLevel}`, // the same reading alerts once
          recipientUserId: follower.followerUserId.toString(),
          type: "emergency-alert",
          title: notificationTitle,
          message: notificationBody,
          data: { userId },
          priority: "high",
        });
    },
  });
}

export async function stopGlucoseEventConsumer(): Promise<void> {
  await consumer.disconnect();
}
