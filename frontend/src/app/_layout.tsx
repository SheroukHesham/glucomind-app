import "@/global.css";

import { ThemeProvider } from "@react-navigation/native";
import { PortalHost } from "@rn-primitives/portal";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useColorScheme } from "nativewind";
import { View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import StoreProvider from "./StoreProvider";
import {
  getThemeVariables,
  NAV_THEME,
  THEME,
  type ColorScheme,
} from "../lib/theme";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Toast from "react-native-toast-message";
import { useAuthBootstrap } from "@/hooks/useAuthBootstrap";
import { getIdToken } from "@firebase/auth";

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const { colorScheme } = useColorScheme();

  const scheme: ColorScheme = colorScheme === "dark" ? "dark" : "light";

  const colors = THEME[scheme];
  const queryClient = new QueryClient();
  const user = useAuthBootstrap();

  // Keep the splash screen up until Firebase has restored the saved session.
  if (user === undefined) return null;
  SplashScreen.hideAsync();
  return (
    <QueryClientProvider client={queryClient}>
      <StoreProvider>
        <ThemeProvider value={NAV_THEME[scheme]}>
          <View
            style={[
              { flex: 1, backgroundColor: colors.background },
              getThemeVariables(scheme),
            ]}
          >
            <StatusBar style={scheme === "dark" ? "light" : "dark"} />

            <SafeAreaView
              style={{
                flex: 1,
                backgroundColor: colors.background,
              }}
            >
              <Stack
                screenOptions={{
                  contentStyle: {
                    backgroundColor: colors.background,
                  },
                  headerStyle: {
                    backgroundColor: colors.card,
                  },
                  headerTintColor: colors.foreground,
                  headerTitleStyle: {
                    color: colors.foreground,
                  },
                }}
              >
                <Stack.Protected guard={!user} redirectTo={"/(tabs)"}>
                  <Stack.Screen
                    name="register"
                    options={{ headerShown: false }}
                  />
                  <Stack.Screen name="login" options={{ headerShown: false }} />
                </Stack.Protected>

                <Stack.Protected guard={!!user} redirectTo={"/login"}>
                  <Stack.Screen
                    name="(tabs)"
                    options={{ headerShown: false }}
                  />
                </Stack.Protected>
              </Stack>
            </SafeAreaView>

            <PortalHost />
            <Toast />
          </View>
        </ThemeProvider>
      </StoreProvider>
    </QueryClientProvider>
  );
}
