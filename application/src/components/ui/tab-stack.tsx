import { Platform } from "react-native";
import { Stack } from "expo-router";
import { ScreenTitle } from "./screen-title";
import { colors } from "./theme";

/**
 * Pile native d'un onglet.
 * - iOS : grand titre natif qui se réduit au défilement. En-tête opaque, de la couleur du fond : un en-tête
 *   transparent laissait un vide en haut sur iPhone (marge calculée deux fois, par l'en-tête et par les onglets natifs).
 * - Android : en-tête Material masqué ; `Screen` dessine un grand titre et un titre compact au défilement.
 */
export function TabStack({ title }: { title: string }) {
  if (Platform.OS === "android") {
    return (
      <ScreenTitle.Provider value={title}>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
          <Stack.Screen name="index" options={{ title }} />
        </Stack>
      </ScreenTitle.Provider>
    );
  }
  return (
    <Stack
      screenOptions={{
        headerTintColor: colors.primary,
        headerTitleStyle: { color: colors.ink, fontWeight: "700" },
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colors.background },
        contentStyle: { backgroundColor: colors.background },
        headerLargeTitleEnabled: true,
        headerLargeStyle: { backgroundColor: colors.background },
        headerLargeTitleStyle: { color: colors.ink, fontWeight: "800" },
      }}
    >
      <Stack.Screen name="index" options={{ title }} />
    </Stack>
  );
}
