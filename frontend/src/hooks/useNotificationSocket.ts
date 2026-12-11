import { useEffect } from "react";
import { AppState } from "react-native";
import { InfiniteData, useQueryClient } from "@tanstack/react-query";

import { getFreshToken } from "@/auth/token";
import { notificationKeys } from "@/lib/queries/keys";
import {
  AppNotification,
  NotificationPage,
  notificationsSocketUrl,
} from "@/api/notifications";

type ServerMessage =
  | { type: "ready"; unreadCount: number }
  | { type: "notification"; notification: AppNotification; unreadCount: number }
  | { type: "unread-count"; unreadCount: number };

type ListCache = InfiniteData<NotificationPage, string | undefined>;

const CLOSE_TOKEN_EXPIRED = 4402; // server: "your token expired, reconnect with a fresh one"
const MAX_BACKOFF_MS = 30_000;

function parse(data: unknown): ServerMessage | null {
  try {
    const msg = JSON.parse(String(data)) as ServerMessage;
    return msg && typeof msg.type === "string" ? msg : null;
  } catch {
    return null;
  }
}

/**
 * Keeps one WebSocket to notification-service open while the component using it is mounted
 * (mount it only for a signed-in user: see NotificationSocket). The socket does not carry
 * data the app depends on, it only keeps the React Query cache current, so every failure
 * degrades to "the badge updates on the next fetch", never to a broken screen.
 *
 *  - authenticates with a fresh Firebase ID token as the first message
 *  - reconnects with exponential backoff (1 s ... 30 s, jittered)
 *  - reconnects immediately with a new token when the server closes with 4402
 *  - closes in the background (FCM covers a sleeping app) and reconnects when the app returns
 *  - after every RE-connect, refetches, because events sent while offline were missed
 */
export function useNotificationSocket(): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    let socket: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let stopped = false; // the hook was cleaned up
    let paused = AppState.currentState !== "active"; // the app is in the background
    let connectedBefore = false;

    const catchUp = () => {
      queryClient.invalidateQueries({ queryKey: notificationKeys.list });
      queryClient.invalidateQueries({ queryKey: notificationKeys.unread });
    };

    const handle = (msg: ServerMessage) => {
      queryClient.setQueryData<number>(
        notificationKeys.unread,
        msg.unreadCount,
      );

      if (msg.type === "ready") {
        attempt = 0;
        if (connectedBefore) catchUp(); // the very first connect has nothing to catch up on
        connectedBefore = true;
      } else if (msg.type === "notification") {
        // Put it on top of the list if the list is loaded; otherwise the screen fetches it when opened.
        queryClient.setQueryData<ListCache>(notificationKeys.list, (old) => {
          if (!old) return old;
          const [first, ...rest] = old.pages;
          if (
            old.pages.some((p) =>
              p.items.some((n) => n.id === msg.notification.id),
            )
          )
            return old;
          return {
            ...old,
            pages: [
              { ...first, items: [msg.notification, ...first.items] },
              ...rest,
            ],
          };
        });
      } else {
        // read on another device: the counter is right, the rows are not
        queryClient.invalidateQueries({ queryKey: notificationKeys.list });
      }
    };

    const connect = () => {
      if (stopped || paused || socket) return;

      const ws = new WebSocket(notificationsSocketUrl());
      socket = ws;

      ws.onopen = async () => {
        try {
          const token = await getFreshToken(); // fresh on EVERY connect, never reused
          if (!token) return ws.close(); // signed out
          if (ws.readyState === WebSocket.OPEN)
            ws.send(JSON.stringify({ type: "auth", token }));
        } catch {
          ws.close();
        }
      };

      ws.onmessage = (event) => {
        const msg = parse(event.data);
        if (msg) handle(msg);
      };

      ws.onerror = () => {}; // onclose always follows; it decides what happens next

      ws.onclose = (event) => {
        if (socket === ws) socket = null;
        if (stopped || paused) return;

        const delay =
          event.code === CLOSE_TOKEN_EXPIRED
            ? 0
            : Math.min(1000 * 2 ** attempt++, MAX_BACKOFF_MS) *
              (0.5 + Math.random() / 2);
        retryTimer = setTimeout(connect, delay);
      };
    };

    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        paused = false;
        clearTimeout(retryTimer);
        attempt = 0;
        connect();
      } else if (state === "background") {
        paused = true;
        clearTimeout(retryTimer);
        socket?.close();
      }
    });

    connect();

    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      appState.remove();
      socket?.close();
      // The hook unmounts on sign-out: the next user must not see this user's inbox.
      queryClient.removeQueries({ queryKey: ["notifications"] });
    };
  }, [queryClient]);
}
