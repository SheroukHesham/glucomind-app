import { startGlucoseEventConsumer } from "./glucoseConsumer";
import { startRegistrationConsumer } from "./registrationConsumer";

/** Call once at startup (replaces the old single start function of consumers.ts). */
export async function startConsumers(): Promise<void> {
  // The registration consumer is not safety-critical: if it fails to start, log it and keep going.
  startRegistrationConsumer().catch((err) =>
    console.error("[registration] consumer failed to start:", err),
  );

  // Glucose alerts ARE critical: a failure here should crash the service so Docker restarts it.
  await startGlucoseEventConsumer();
}
