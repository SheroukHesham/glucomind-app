import { useColorScheme } from "nativewind";
import { THEME, type ColorScheme } from "@/lib/theme";

export function useThemeColors() {
  const { colorScheme } = useColorScheme();
  const scheme: ColorScheme = colorScheme === "dark" ? "dark" : "light";
  return { scheme, colors: THEME[scheme], isDark: scheme === "dark" };
}
