import { useNotificationSocket } from "./useNotificationSocket";

/** Renders nothing. Mount it only while a user is signed in: {user && <NotificationSocket />}. */
export function NotificationSocket() {
  useNotificationSocket();
  return null;
}
