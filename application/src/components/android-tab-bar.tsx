import { useEffect, useState, type ComponentProps } from "react";
import { Animated, Keyboard, Pressable, Text, View, type LayoutChangeEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Tabs } from "expo-router";
import { haptic } from "./ui/haptics";
import { Icon, type IconName } from "./ui/primitives";
import { useResponsive } from "./ui/responsive";
import { colors } from "./ui/theme";

type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>["tabBar"]>>[0];

export type TabItem = { name: string; label: string; icon: IconName; badge?: number };

const BAR_HEIGHT = 68;
const INSET = 6;
const spring = { useNativeDriver: true, damping: 18, stiffness: 220, mass: 0.9 } as const;

/** Le clavier ouvert masque la barre (formulaires Allergies, Effet indésirable). */
function useKeyboardVisible() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setVisible(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setVisible(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return visible;
}

/**
 * Barre d'onglets MedTrack pour Android : carte flottante arrondie, pastille verte qui glisse vers l'onglet actif,
 * icône active agrandie, badge des prises à renseigner. iOS garde la barre native (Liquid Glass).
 */
export function AndroidTabBar({ state, emitter, navigateToTab, descriptors, items }: TabBarProps & { items: TabItem[] }) {
  const insets = useSafeAreaInsets();
  const { isTablet } = useResponsive();
  const keyboard = useKeyboardVisible();
  const [rowWidth, setRowWidth] = useState(0);
  const [indicator] = useState(() => new Animated.Value(state.index));
  const itemWidth = rowWidth ? rowWidth / state.routes.length : 0;

  useEffect(() => {
    Animated.spring(indicator, { toValue: state.index, ...spring }).start();
  }, [indicator, state.index]);

  if (keyboard) return null;

  return (
    <View style={{ backgroundColor: colors.background, paddingHorizontal: isTablet ? 24 : 12, paddingTop: 6, paddingBottom: Math.max(insets.bottom, 10) }}>
      <View
        style={{
          alignSelf: "center", width: "100%", maxWidth: isTablet ? 560 : undefined, height: BAR_HEIGHT, borderRadius: 26, backgroundColor: colors.card,
          elevation: 10, shadowColor: "#0b2e27", shadowOpacity: 0.12, shadowRadius: 18, shadowOffset: { width: 0, height: 6 },
          borderWidth: 1, borderColor: "#e8efec",
        }}
      >
        <View accessibilityRole="tablist" style={{ flex: 1, flexDirection: "row" }} onLayout={(event: LayoutChangeEvent) => setRowWidth(event.nativeEvent.layout.width)}>
          {itemWidth ? (
            <Animated.View
              pointerEvents="none"
              style={{
                position: "absolute", top: INSET, bottom: INSET, left: INSET, width: itemWidth - INSET * 2, borderRadius: 20,
                backgroundColor: colors.primarySoft,
                transform: [{ translateX: indicator.interpolate({ inputRange: [0, Math.max(1, state.routes.length - 1)], outputRange: [0, itemWidth * Math.max(1, state.routes.length - 1)] }) }],
              }}
            />
          ) : null}
          {state.routes.map((route, index) => {
            const item = items.find((entry) => entry.name === route.name);
            const focused = state.index === index;
            const label = item?.label ?? descriptors[route.key]?.options.title ?? route.name;
            const onPress = () => {
              haptic.select();
              // Même logique que la barre intégrée : un nouvel appui sur l'onglet actif remonte en haut de sa pile.
              const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
              if (!focused && !event.defaultPrevented) navigateToTab(route.key);
            };
            const onLongPress = () => { emitter.emit({ type: "tabLongPress", target: route.key }); };
            return (
              <TabButton key={route.key} label={label} icon={item?.icon} badge={item?.badge ?? 0} focused={focused} onPress={onPress} onLongPress={onLongPress} />
            );
          })}
        </View>
      </View>
    </View>
  );
}

function TabButton({ label, icon, badge, focused, onPress, onLongPress }: {
  label: string; icon?: IconName; badge: number; focused: boolean; onPress: () => void; onLongPress: () => void;
}) {
  const [scale] = useState(() => new Animated.Value(focused ? 1 : 0));
  useEffect(() => {
    Animated.spring(scale, { toValue: focused ? 1 : 0, ...spring }).start();
  }, [focused, scale]);
  const tint = focused ? colors.primaryDark : colors.muted;
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={badge ? `${label}, ${badge} à renseigner` : label}
      onPress={onPress}
      onLongPress={onLongPress}
      android_ripple={{ color: "rgba(10, 122, 106, 0.12)", borderless: true, radius: 34 }}
      style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 3 }}
    >
      <Animated.View style={{ transform: [{ scale: scale.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] }) }, { translateY: scale.interpolate({ inputRange: [0, 1], outputRange: [0, -1] }) }] }}>
        {icon ? <Icon name={icon} size={23} color={tint} /> : null}
        {badge > 0 ? (
          <View style={{ position: "absolute", top: -5, right: -11, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 9, backgroundColor: colors.danger, borderWidth: 2, borderColor: colors.card, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: "#ffffff", fontSize: 10, fontWeight: "800", lineHeight: 12 }}>{badge > 9 ? "9+" : badge}</Text>
          </View>
        ) : null}
      </Animated.View>
      <Text numberOfLines={1} style={{ fontSize: 11, fontWeight: focused ? "800" : "600", color: tint, letterSpacing: 0.1 }}>{label}</Text>
    </Pressable>
  );
}
