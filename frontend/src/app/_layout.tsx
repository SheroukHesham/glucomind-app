import "@/global.css";

import { ThemeProvider } from "@react-navigation/native";
import { PortalHost } from "@rn-primitives/portal";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useColorScheme } from "nativewind";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Toast from "react-native-toast-message";

import StoreProvider from "./StoreProvider";
import {
  getThemeVariables,
  NAV_THEME,
  THEME,
  type ColorScheme,
} from "../lib/theme";
import { AuthProvider, useAuthState } from "@/auth/authProvider";
import { NotificationSocket } from "@/notifications/NotificationSocket";

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <AuthProvider>
      <QueryClientProvider client={queryClient}>
        <StoreProvider>
          <AppShell />
        </StoreProvider>
      </QueryClientProvider>
    </AuthProvider>
  );
}

function AppShell() {
  const { colorScheme } = useColorScheme();
  const scheme: ColorScheme = colorScheme === "dark" ? "dark" : "light";
  const colors = THEME[scheme];

  const user = useAuthState(); // undefined = restoring, null = signed out, User = signed in
  const ready = user !== undefined;

  // keep the splash screen up until Firebase has restored the saved session
  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;

  return (
    <ThemeProvider value={NAV_THEME[scheme]}>
      {user && <NotificationSocket />}
      <View
        style={[
          { flex: 1, backgroundColor: colors.background },
          getThemeVariables(scheme),
        ]}
      >
        <StatusBar style={scheme === "dark" ? "light" : "dark"} />
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
          <Stack
            screenOptions={{
              contentStyle: { backgroundColor: colors.background },
              headerStyle: { backgroundColor: colors.card },
              headerTintColor: colors.foreground,
              headerTitleStyle: { color: colors.foreground },
            }}
          >
            <Stack.Protected guard={!user}>
              <Stack.Screen name="register" options={{ headerShown: false }} />
              <Stack.Screen name="login" options={{ headerShown: false }} />
            </Stack.Protected>

            <Stack.Protected guard={!!user}>
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
              <Stack.Screen
                name="profile"
                options={{
                  title: "Profile",
                  headerBackTitle: "Back",
                  headerTitleAlign: "center",
                }}
              />
              <Stack.Screen
                name="about"
                options={{
                  title: "About",
                  headerBackTitle: "Back",
                  headerTitleAlign: "center",
                }}
              />
            </Stack.Protected>
          </Stack>
        </SafeAreaView>
        <PortalHost />
        <Toast />
      </View>
    </ThemeProvider>
  );
}
