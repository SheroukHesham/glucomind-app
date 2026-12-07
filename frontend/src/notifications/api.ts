import { apiFetch } from "@/api/client";
import { API } from "@/config/api";

export type NotificationType =
  | "medication-reminder"
  | "emergency-alert"
  | "follower-invitation"
  | "follower-accepted"
  | "follower-declined"
  | "follower-removed"
  | "follower-left";

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  data: Record<string, string>;
  read: boolean;
  createdAt: string;
}

export interface NotificationPage {
  items: AppNotification[];
  nextCursor: string | null;
  unreadCount: number;
}

export const fetchNotifications = (cursor?: string) =>
  apiFetch<NotificationPage>(
    `${API.notifications}?limit=20${cursor ? `&cursor=${cursor}` : ""}`,
    { auth: true },
  );

export const fetchUnreadCount = () =>
  apiFetch<{ unreadCount: number }>(`${API.notifications}/unread-count`, {
    auth: true,
  });

export const markNotificationRead = (id: string) =>
  apiFetch<{ unreadCount: number }>(`${API.notifications}/${id}/read`, {
    method: "POST",
    auth: true,
  });

export const markAllNotificationsRead = () =>
  apiFetch<{ unreadCount: number }>(`${API.notifications}/read-all`, {
    method: "POST",
    auth: true,
  });

/** http://host/notifications -> ws://host/notifications/ws  (https -> wss) */
export const notificationsSocketUrl = (): string =>
  `${API.notifications.replace(/^http/, "ws")}/ws`;
