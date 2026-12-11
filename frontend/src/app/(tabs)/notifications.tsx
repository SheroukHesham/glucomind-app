import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  View,
} from "react-native";
import { useRouter, type Href } from "expo-router";
import type { AppNotification } from "@/api/notifications";
import {
  useMarkAllRead,
  useMarkRead,
  useNotificationList,
  useUnreadCount,
} from "@/lib/queries/notifications";
import { useThemeColors } from "@/hooks/use-theme-color";
import { Text } from "@/components/ui/text";
import { useInvitationResponse } from "@/lib/queries/emergency";
import Toast from "react-native-toast-message";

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
  const response = useInvitationResponse();
  const [answered, setAnswered] = useState<
    Record<string, "accepted" | "declined">
  >({});

  const items = list.data?.pages.flatMap((p) => p.items) ?? [];

  const open = useCallback(
    (n: AppNotification) => {
      if (!n.read) markRead.mutate(n.id);
      const href = destination(n);
      if (href) router.push(href);
    },
    [markRead, router],
  );

  const respond = async (
    n: AppNotification,
    status: "accepted" | "declined",
  ) => {
    const invitationId = n.data.invitationId;
    console.log(invitationId);
    if (!invitationId) return;
    try {
      await response.mutateAsync({ invitationId, status });
      setAnswered((prev) => ({
        ...prev,
        [n.id]: status === "accepted" ? "accepted" : "declined",
      }));
      if (!n.read) markRead.mutate(n.id);
    } catch (err) {
      console.log(err);
      Toast.show({
        type: "error",
        text1: "An error occurred responding to request.",
      });
    }
  };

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
        <Text variant={"h3"}>Notifications</Text>
        {unread > 0 && (
          <Pressable
            onPress={() => markAllRead.mutate()}
            disabled={markAllRead.isPending}
          >
            <Text>Mark all read</Text>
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
            variant={"muted"}
            style={{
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
            <View>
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

                    fontWeight: item.read ? "400" : "700",
                  }}
                  numberOfLines={1}
                >
                  {item.title}
                </Text>
                <Text
                  variant={"muted"}
                  style={{ fontSize: 12 }}
                  className="flex-row self-end "
                >
                  {timeAgo(item.createdAt)}
                </Text>
              </View>
              <Text variant={"muted"} style={{ marginTop: 4 }}>
                {item.message}
              </Text>
            </View>
            {item.type === "follower-invitation" &&
              (answered[item.id] ? (
                <Text variant={"muted"} className="mt-4">
                  {answered[item.id] === "accepted" ? "Accepted" : "Declined"}
                </Text>
              ) : (
                <View className="flex-row items-center justify-around mt-4">
                  <Pressable
                    disabled={response.isPending}
                    onPress={() => respond(item, "accepted")}
                    className="border border-primary px-14 py-2 rounded-md bg-border"
                  >
                    <Text className="text-primary">Accept</Text>
                  </Pressable>
                  <Pressable
                    disabled={response.isPending}
                    onPress={() => respond(item, "declined")}
                    className="border border-destructive px-14 py-2 rounded-md bg-destructive-foreground"
                  >
                    <Text className="text-destructive">Decline</Text>
                  </Pressable>
                </View>
              ))}
          </Pressable>
        )}
      />
    </View>
  );
}
