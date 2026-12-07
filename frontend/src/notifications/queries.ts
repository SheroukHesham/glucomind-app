import {
  InfiniteData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  AppNotification,
  NotificationPage,
  fetchNotifications,
  fetchUnreadCount,
  markAllNotificationsRead,
  markNotificationRead,
} from "./api";

// Keys are user-independent on purpose: useNotificationSocket removes every ["notifications"]
// query when it unmounts on sign-out, so one user's inbox can never show up for the next one.
export const notificationKeys = {
  unread: ["notifications", "unread"] as const,
  list: ["notifications", "list"] as const,
};

type ListCache = InfiniteData<NotificationPage, string | undefined>;

/** The badge number. The socket keeps it fresh; the query is the fallback and the first value. */
export function useUnreadCount(): number {
  const { data } = useQuery({
    queryKey: notificationKeys.unread,
    queryFn: async () => (await fetchUnreadCount()).unreadCount,
    staleTime: 60_000,
  });
  return data ?? 0;
}

export function useNotificationList() {
  return useInfiniteQuery({
    queryKey: notificationKeys.list,
    queryFn: ({ pageParam }) => fetchNotifications(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** Marks one notification read, optimistically: the row and the badge change at once. */
export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: markNotificationRead,
    onMutate: async (id: string) => {
      await qc.cancelQueries({ queryKey: notificationKeys.list });
      const cache = qc.getQueryData<ListCache>(notificationKeys.list);
      const wasUnread = cache?.pages.some((p) => p.items.some((n) => n.id === id && !n.read));

      qc.setQueryData<ListCache>(notificationKeys.list, (old) =>
        old && {
          ...old,
          pages: old.pages.map((p) => ({
            ...p,
            items: p.items.map((n) => (n.id === id ? { ...n, read: true } : n)),
          })),
        },
      );
      if (wasUnread) {
        qc.setQueryData<number>(notificationKeys.unread, (c) => Math.max((c ?? 1) - 1, 0));
      }
    },
    // The server's number is the truth: it replaces whatever we guessed.
    onSuccess: ({ unreadCount }) => qc.setQueryData(notificationKeys.unread, unreadCount),
    onError: () => {
      qc.invalidateQueries({ queryKey: notificationKeys.list });
      qc.invalidateQueries({ queryKey: notificationKeys.unread });
    },
  });
}

export function useMarkAllRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: markAllNotificationsRead,
    onSuccess: ({ unreadCount }) => {
      qc.setQueryData(notificationKeys.unread, unreadCount);
      qc.setQueryData<ListCache>(notificationKeys.list, (old) =>
        old && {
          ...old,
          pages: old.pages.map((p) => ({
            ...p,
            items: p.items.map((n): AppNotification => ({ ...n, read: true })),
          })),
        },
      );
    },
  });
}
