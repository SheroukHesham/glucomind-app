// Copy into every service that creates notifications (medication-service, emergency-service,
// user-service...), next to its other Kafka code, with ./contracts/notifications synced from libs/.
import { Kafka, type Producer } from "kafkajs";
import {
  type NotificationRequest,
  type NotificationRequestedEvent,
} from "./contracts/notifications";
import { TOPICS } from "./contracts/topics";

const kafka = new Kafka({
  clientId: `${process.env.SERVICE_NAME ?? "medication-service"}-notifications`,
  brokers: [process.env.KAFKA_BROKER ?? "kafka:9092"],
});

let producer: Producer | undefined;
let connecting: Promise<Producer> | undefined;

function getProducer(): Promise<Producer> {
  if (producer) return Promise.resolve(producer);
  // concurrent first calls share ONE connect
  connecting ??= (async () => {
    const p = kafka.producer({ idempotent: true });
    await p.connect();
    producer = p;
    return p;
  })().catch((err) => {
    connecting = undefined; // let the next call retry
    throw err;
  });
  return connecting;
}

/**
 * Asks notification-service to notify one user. Resolves once Kafka has the event (acks: all).
 * Throws if it could not be published: let the caller's own retry (BullMQ attempt, Kafka
 * redelivery) run it again. Repeating a call is safe because the dedupeKey makes the
 * notification exactly-once on the receiving side.
 */
export async function publishNotification(
  request: NotificationRequest,
): Promise<void> {
  const event: NotificationRequestedEvent = {
    ...request,
    kind: "notification-requested",
    occurredAt: new Date().toISOString(),
  };
  const p = await getProducer();
  console.log("publishing");
  await p.send({
    topic: TOPICS.NOTIFICATIONS,
    acks: -1,
    messages: [{ key: request.recipientUserId, value: JSON.stringify(event) }],
  });
  console.log("published");
}
