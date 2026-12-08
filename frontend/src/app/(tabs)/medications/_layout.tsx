import { useThemeColors } from "@/hooks/use-theme-color";
import { Stack } from "expo-router";

const _layout = () => {
  const { colors } = useThemeColors();
  return (
    <Stack
      screenOptions={{
        header: () => {
          return null;
        },
      }}
    >
      <Stack.Screen
        name="medication-details"
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="medication-form
              "
        options={{ headerShown: false }}
      />
    </Stack>
  );
};

export default _layout;
