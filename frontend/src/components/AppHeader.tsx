import { Pressable, Text, View } from "react-native";
import { DrawerActions } from "@react-navigation/native";
import { useNavigation, useRouter } from "expo-router";

import type { ThemeColors } from "../lib/theme";
import { Menu, UserCircle2 } from "lucide-react-native";

type Props = {
  colors: ThemeColors;
};

export function HeaderMenuButton({ colors }: Props) {
  const navigation = useNavigation();

  return (
    <Pressable
      onPress={() => navigation.dispatch(DrawerActions.toggleDrawer())}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel="Open navigation menu"
      style={{ marginLeft: 16 }}
    >
      <Menu size={26} color={colors.foreground} />
    </Pressable>
  );
}

export function HeaderTitle({ colors }: Props) {
  return (
    <Text
      style={{
        color: colors.foreground,
        fontSize: 18,
        fontWeight: "700",
        letterSpacing: 0.3,
      }}
    >
      GlucoMind
    </Text>
  );
}

export function HeaderProfileButton({ colors }: Props) {
  const router = useRouter();

  return (
    <Pressable
      onPress={() => router.push("/profile")}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel="Open profile"
      style={{ marginRight: 16 }}
    >
      <UserCircle2 size={30} color={colors.foreground} />
    </Pressable>
  );
}
