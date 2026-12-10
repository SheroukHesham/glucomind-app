import { DeliveredEvent } from "./models/DeliveredEvent";

const isDuplicateKey = (err: unknown) =>
  (err as { code?: number })?.code === 11000;

export async function wasDelivered(
  recipientUserId: string,
  dedupeKey: string,
): Promise<boolean> {
  return (
    (await DeliveredEvent.countDocuments({ recipientUserId, dedupeKey })) > 0
  );
}

export async function markDelivered(
  recipientUserId: string,
  dedupeKey: string,
): Promise<void> {
  try {
    await DeliveredEvent.create({ recipientUserId, dedupeKey });
  } catch (err) {
    if (!isDuplicateKey(err)) throw err;
  }
}
