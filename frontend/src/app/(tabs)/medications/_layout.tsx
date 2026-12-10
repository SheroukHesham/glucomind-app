import { Stack } from "expo-router";

export default function MedicationsLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="medication-details" />
      <Stack.Screen name="medication-form" />
    </Stack>
  );
}
