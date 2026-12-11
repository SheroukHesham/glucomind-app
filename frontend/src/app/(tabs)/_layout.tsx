import { useColorScheme } from "nativewind";
import { THEME, type ColorScheme } from "../../lib/theme";
import { useUnreadCount } from "@/lib/queries/notifications";
import { router, Tabs } from "expo-router";
import {
  Bell,
  Home,
  Info,
  MonitorActivity,
  Pill,
  User,
  UtensilsCrossed,
} from "lucide-react-native";
import { Pressable, View } from "react-native";
import { Text } from "@/components/ui/text";

export default function TabLayout() {
  const { colorScheme } = useColorScheme();
  const scheme: ColorScheme = colorScheme === "dark" ? "dark" : "light";
  const colors = THEME[scheme];
  const unread = useUnreadCount();

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.primary,
        headerStyle: {
          backgroundColor: colors.border,
          height: 80,
        },

        tabBarStyle: {
          backgroundColor: colors.border,
          borderColor: colors.border,
          height: 60,
          flexDirection: "row",
          alignItems: "center",
          marginHorizontal: 20,
          borderRadius: 20,
          justifyContent: "space-around",
        },
        headerTitleAlign: "center",

        tabBarInactiveTintColor: colors.foreground,
        tabBarShowLabel: false, // Remove if keeping labels

        tabBarItemStyle: {
          justifyContent: "center",
          alignItems: "center",
        },
        tabBarIconStyle: {
          justifyContent: "center",
          alignItems: "center",
          marginTop: 0,
          marginBottom: 0,
        },
        headerTitle: ({}) => {
          return <Text className="text-lg font-semibold">GlucoMind</Text>;
        },
        headerLeft: () => {
          return (
            <View className="pl-5 flex-row items-center justify-center gap-x-3">
              <Pressable onPress={() => router.push("/about")}>
                <Info color={colors.foreground} size={25} />
              </Pressable>
            </View>
          );
        },
        headerRight: () => {
          return (
            <View className="pr-5 flex-row items-center justify-center gap-x-3">
              <Pressable
                onPress={() => {
                  router.push("/profile");
                }}
              >
                <User color={colors.foreground} size={25} />
              </Pressable>
            </View>
          );
        },
      }}
      backBehavior="history"
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Home",
          tabBarIcon: ({ color }) => <Home color={color} />,
        }}
      />
      <Tabs.Screen
        name="glucose"
        options={{
          title: "Glucose Monitoring",
          tabBarIcon: ({ color }) => <MonitorActivity color={color} />,
        }}
      />
      <Tabs.Screen
        name="meals"
        options={{
          title: "Meals",
          tabBarIcon: ({ color }) => <UtensilsCrossed color={color} />,
        }}
      />
      <Tabs.Screen
        name="medications"
        options={{
          title: "Medications",
          tabBarIcon: ({ color }) => <Pill color={color} />,
        }}
      />
      <Tabs.Screen
        name="notifications"
        options={{
          title: "Notifications",
          tabBarBadge: unread > 0 ? (unread > 99 ? "99+" : unread) : undefined,
          tabBarBadgeStyle: { fontSize: 12 },
          tabBarIcon: ({ color }) => <Bell color={color} />,
        }}
      />
    </Tabs>
  );
}
