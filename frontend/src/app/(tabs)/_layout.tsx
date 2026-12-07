import { Drawer } from "expo-router/drawer";
import { useColorScheme } from "nativewind";

import { THEME, type ColorScheme } from "../../lib/theme";
import {
  HeaderMenuButton,
  HeaderProfileButton,
  HeaderTitle,
} from "../../components/AppHeader";
import { useUnreadCount } from "@/notifications/queries";
import { Tabs } from "expo-router";

export default function TabLayout() {
  const { colorScheme } = useColorScheme();
  const scheme: ColorScheme = colorScheme === "dark" ? "dark" : "light";
  const colors = THEME[scheme];
  const unread = useUnreadCount();

  return (
    <Drawer
      backBehavior="history"
      screenOptions={{
        // Header layout: [menu]   GlucoMind   [profile]
        headerLeft: () => <HeaderMenuButton colors={colors} />,
        headerTitle: () => <HeaderTitle colors={colors} />,
        headerRight: () => <HeaderProfileButton colors={colors} />,
        headerTitleAlign: "center",

        headerStyle: { backgroundColor: colors.card },
        headerTintColor: colors.foreground,

        drawerStyle: { backgroundColor: colors.card },
        drawerActiveTintColor: colors.primary,
        drawerInactiveTintColor: colors.mutedForeground,
        drawerActiveBackgroundColor: colors.accent,
        drawerLabelStyle: { fontWeight: "500" },
        drawerItemStyle: { marginVertical: 5, borderRadius: 8 },

        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Drawer.Screen
        name="index"
        options={{ drawerLabel: "Dashboard", title: "Dashboard" }}
      />
      <Drawer.Screen
        name="about"
        options={{ drawerLabel: "About Us", title: "About Us" }}
      />
      <Drawer.Screen
        name="meals"
        options={{ drawerLabel: "Meals", title: "Meals" }}
      />
      <Drawer.Screen
        name="medications"
        options={{ drawerLabel: "Medications", title: "Medications" }}
      />

      <Drawer.Screen
        name="medication-details"
        options={{
          title: "Medication Details",
          drawerItemStyle: { display: "none" },
        }}
      />
      <Drawer.Screen
        name="medication-form"
        options={{
          title: "Medication",
          drawerItemStyle: { display: "none" },
        }}
      />
      <Drawer.Screen
        name="profile"
        options={{
          title: "Profile",
          drawerItemStyle: { display: "none" },
        }}
      />
      {/* <Drawer.Screen
        name="notifications"
        options={{
          title: "Notifications",
          drawerItemStyle: { display: "none" },
        }}
      /> */}
      <Tabs.Screen
        name="notifications"
        options={{
          title: "Notifications",
          tabBarBadge: unread > 0 ? (unread > 99 ? "99+" : unread) : undefined,
          // tabBarIcon: ...
        }}
      />
    </Drawer>
  );
}
