import { Platform } from "react-native";
import { Stack } from "expo-router";
import { colors } from "./theme";

/**
 * Pile native d'un onglet : grand titre iOS qui se réduit au défilement, en-tête Material sur Android.
 * En-tête opaque, de la couleur du fond : un en-tête transparent laissait un vide en haut sur iPhone
 * (marge calculée deux fois, par l'en-tête et par les onglets natifs).
 */
export function TabStack({ title }: { title: string }) {
  return (
    <Stack
      screenOptions={{
        headerTintColor: colors.primary,
        headerTitleStyle: { color: colors.ink, fontWeight: "700" },
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colors.background },
        contentStyle: { backgroundColor: colors.background },
        ...Platform.select({
          ios: {
            headerLargeTitleEnabled: true,
            headerLargeStyle: { backgroundColor: colors.background },
            headerLargeTitleStyle: { color: colors.ink, fontWeight: "800" },
          },
          default: {},
        }),
      }}
    >
      <Stack.Screen name="index" options={{ title }} />
    </Stack>
  );
}
