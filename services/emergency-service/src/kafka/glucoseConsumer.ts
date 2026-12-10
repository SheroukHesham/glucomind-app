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
import userDirectory from "../models/userDirectory";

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

function alertText(
  criticality: string | undefined,
  level: number,
  trend: string,
  who: string | null, // null = the message is for the patient himself
) {
  const subject = who ? `${who}'s glucose is` : "Your glucose is";
  switch (criticality) {
    case "slightly_abnormal":
      return {
        title: "⚠️ Glucose slightly abnormal",
        message: `${subject} ${level} mg/dL (${trend}). ${who ? "Keep an eye on them." : "Monitor closely."}`,
      };
    case "high_low":
      return {
        title: "❗ Glucose high/low",
        message: `${subject} ${level} mg/dL (${trend}). ${who ? "They may need help." : "Take action if needed."}`,
      };
    case "critical":
      return {
        title: "🚨 Critical glucose alert",
        message: `CRITICAL: ${subject} ${level} mg/dL (${trend}). ${who ? "Check on them now!" : "Seek help immediately!"}`,
      };
    default:
      return {
        title: "🚨 Blood glucose alert",
        message: `${subject} ${level} mg/dL. ${who ? "Please check on them." : "Please take action!"}`,
      };
  }
}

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
      // One id per reading, identical on redelivery. Use the reading's own timestamp field if
      // your event has one under another name (check the cgm payload), otherwise Kafka's.
      const readingId = message.timestamp;

      const alertFor = (recipientUserId: string, who: string | null) => {
        const { title, message: text } = alertText(
          criticality,
          glucoseLevel,
          trend,
          who,
        );
        return publishNotification({
          dedupeKey: `glucose:${userId}:${readingId}`, // per recipient on the receiving side
          recipientUserId,
          type: "emergency-alert",
          title,
          message: text,
          data: { userId },
          priority: "high",
        });
      };

      try {
        await alertFor(userId, null); // the patient first: nothing below can delay or block it

        const [followers, patient] = await Promise.all([
          getPatientFollowers(userId),
          userDirectory.findOne({ userId }).lean(), // same import as in followerInvitationService
        ]);
        const who = patient?.name ?? "Your patient";

        const results = await Promise.allSettled(
          followers.map((f) => alertFor(f.followerUserId.toString(), who)),
        );
        const failed = results.filter((r) => r.status === "rejected");
        if (failed.length > 0)
          throw new Error(`${failed.length} follower alert(s) not published`);
      } catch (error) {
        // Rethrow: Kafka redelivers the reading. Alerts already published are not pushed twice,
        // because the same dedupeKey is recognised by notification-service.
        console.error(
          "[emergency] glucose alert failed, will be retried:",
          error,
        );
        throw error;
      }
    },
  });
}

export async function stopGlucoseEventConsumer(): Promise<void> {
  await consumer.disconnect();
}
