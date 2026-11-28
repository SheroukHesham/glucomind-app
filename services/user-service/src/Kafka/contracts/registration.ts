// CANONICAL COPY: edit only in libs/event-contracts/.
// Copies in services/*/src/kafka/contracts/ are overwritten by scripts/sync-contracts.sh.
//
// Registration saga, one topic (TOPICS.REGISTRATION), key = userId so every event of one
// registration lands in the same partition and is consumed in order.
//
//   user-service            -> user-success             (pending user created; diet slice + followers)
//   recommendation-service  -> recommendation-success | recommendation-failure
//   user-service            -> saga-complete | saga-failure
//
// Every service reads the whole topic and ignores the statuses it does not care about.

import { IAuthData } from "../../interfaces";

export const REGISTRATION_STATUSES = [
  "user-success",
  "recommendation-success",
  "recommendation-failure",
  "saga-complete",
  "saga-failure",
] as const;
export type RegistrationStatus = (typeof REGISTRATION_STATUSES)[number];
/** @deprecated old name, kept so existing imports keep compiling. */
export type REGISTRATION_STEPS_STATUS = RegistrationStatus;

/** The slice of the registration form that recommendation-service stores. */
export interface DietSlice {
  timezone: string;
  age: number;
  gender: "Male" | "Female";
  dailyCalories: number;
  dietaryRestrictions: string[];
  medicalConditions: string[];
  likedMeals: string[];
  dislikedMeals: string[];
}

/** One follower to invite; emergency-service stores these. */
export interface EmergencySlice {
  follower: {
    name: string;
    email: string;
  };
}

export interface RegistrationInput {
  diet: DietSlice;
  auth: IAuthData;
  followers: EmergencySlice[];
}

/**
 * user-success carries both slices in ONE flat object, so each consumer reads what it needs:
 * recommendation-service reads the DietSlice fields, emergency-service reads `followers`.
 */
export type UserSuccessPayload = DietSlice & { followers: EmergencySlice[] };

interface BaseEvent<S extends RegistrationStatus> {
  status: S;
  userId: string;
  occurredAt: string; // ISO 8601
}

export interface UserSuccessEvent extends BaseEvent<"user-success"> {
  payload: UserSuccessPayload;
}
export interface RecommendationSuccessEvent extends BaseEvent<"recommendation-success"> {}
export interface RecommendationFailureEvent extends BaseEvent<"recommendation-failure"> {
  error: string; // safe to log, not necessarily to show to the end user
}
/** `user` lets other services learn who just registered without calling user-service. */
export interface SagaCompleteEvent extends BaseEvent<"saga-complete"> {
  user: { name: string; email: string };
}
export interface SagaFailureEvent extends BaseEvent<"saga-failure"> {
  error: string;
}

export type RegistrationEvent =
  | UserSuccessEvent
  | RecommendationSuccessEvent
  | RecommendationFailureEvent
  | SagaCompleteEvent
  | SagaFailureEvent;

/** The event type for one status, e.g. EventOf<"user-success"> = UserSuccessEvent. */
export type EventOf<S extends RegistrationStatus> = Extract<
  RegistrationEvent,
  { status: S }
>;

/** What the caller supplies when publishing: everything except the fields the producer fills in. */
export type EventData<S extends RegistrationStatus> = Omit<
  EventOf<S>,
  "status" | "userId" | "occurredAt"
>;

/** Runtime guard: Kafka messages come from outside, never trust their shape. */
export function isRegistrationEvent(v: unknown): v is RegistrationEvent {
  if (typeof v !== "object" || v === null) return false;
  const e = v as Record<string, unknown>;
  return (
    typeof e.userId === "string" &&
    e.userId !== "" &&
    typeof e.status === "string" &&
    (REGISTRATION_STATUSES as readonly string[]).includes(e.status)
  );
}
