import { useCallback } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  Text,
  View,
} from "react-native";
import { useRouter, type Href } from "expo-router";
import type { AppNotification } from "@/notifications/api";
import {
  useMarkAllRead,
  useMarkRead,
  useNotificationList,
  useUnreadCount,
} from "@/notifications/queries";
import { useThemeColors } from "@/hooks/use-theme-color";

/** Where tapping a notification goes. Adjust the paths to your routes. */
function destination(n: AppNotification): Href | null {
  switch (n.type) {
    case "follower-invitation":
      return "/followers/invitations" as Href; // accept / decline screen
    case "follower-accepted":
    case "follower-declined":
    case "follower-left":
    case "follower-removed":
      return "/followers" as Href;
    case "medication-reminder":
      return "/medications" as Href;
    case "emergency-alert":
      return "/" as Href; // the glucose dashboard
    default:
      return null;
  }
}

function timeAgo(iso: string): string {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(iso).toLocaleDateString();
}

export default function NotificationsScreen() {
  const { colors } = useThemeColors();
  const router = useRouter();
  const unread = useUnreadCount();
  const list = useNotificationList();
  const markRead = useMarkRead();
  const markAllRead = useMarkAllRead();

  const items = list.data?.pages.flatMap((p) => p.items) ?? [];

  const open = useCallback(
    (n: AppNotification) => {
      if (!n.read) markRead.mutate(n.id);
      const href = destination(n);
      if (href) router.push(href);
    },
    [markRead, router],
  );

  if (list.isPending) {
    return (
      <View style={{ flex: 1, justifyContent: "center" }}>
        <ActivityIndicator color={colors.foreground} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          padding: 16,
        }}
      >
        <Text
          style={{ color: colors.foreground, fontSize: 20, fontWeight: "600" }}
        >
          Notifications
        </Text>
        {unread > 0 && (
          <Pressable
            onPress={() => markAllRead.mutate()}
            disabled={markAllRead.isPending}
          >
            <Text style={{ color: colors.primary }}>Mark all read</Text>
          </Pressable>
        )}
      </View>

      <FlatList
        data={items}
        keyExtractor={(n) => n.id}
        refreshControl={
          <RefreshControl
            refreshing={list.isRefetching && !list.isFetchingNextPage}
            onRefresh={() => {
              list.refetch();
            }}
          />
        }
        onEndReached={() =>
          list.hasNextPage && !list.isFetchingNextPage && list.fetchNextPage()
        }
        onEndReachedThreshold={0.5}
        ListEmptyComponent={
          <Text
            style={{
              color: colors.mutedForeground,
              textAlign: "center",
              marginTop: 48,
            }}
          >
            No notifications yet
          </Text>
        }
        ListFooterComponent={
          list.isFetchingNextPage ? (
            <ActivityIndicator style={{ margin: 16 }} />
          ) : undefined
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => open(item)}
            style={{
              padding: 16,
              borderBottomWidth: 1,
              borderBottomColor: colors.border,
              backgroundColor: item.read ? "transparent" : colors.card,
            }}
          >
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
            >
              {!item.read && (
                <View
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: colors.primary,
                  }}
                />
              )}
              <Text
                style={{
                  flex: 1,
                  color: colors.foreground,
                  fontWeight: item.read ? "400" : "700",
                }}
                numberOfLines={1}
              >
                {item.title}
              </Text>
              <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>
                {timeAgo(item.createdAt)}
              </Text>
            </View>
            <Text style={{ color: colors.mutedForeground, marginTop: 4 }}>
              {item.message}
            </Text>
          </Pressable>
        )}
      />
    </View>
  );
}
