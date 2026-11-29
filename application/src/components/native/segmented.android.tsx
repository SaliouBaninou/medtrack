import { useEffect, useState } from "react";
import { Animated, Pressable, Text, View, type LayoutChangeEvent } from "react-native";
import { colors } from "../ui/theme";
import { haptic } from "../ui/haptics";
import type { SegmentedProps } from "./segmented.types";

const PAD = 4;

/**
 * Contrôle segmenté MedTrack pour Android : piste vert pâle arrondie, pastille verte qui glisse vers le choix actif,
 * onde d'appui Material. (iOS garde le contrôle segmenté natif.)
 */
export function Segmented<T extends string>({ options, value, onChange, accessibilityLabel }: SegmentedProps<T>) {
  const [width, setWidth] = useState(0);
  const index = Math.max(0, options.findIndex((option) => option.value === value));
  const [position] = useState(() => new Animated.Value(index));
  const segment = width ? (width - PAD * 2) / options.length : 0;

  useEffect(() => {
    Animated.spring(position, { toValue: index, useNativeDriver: true, damping: 20, stiffness: 240, mass: 0.8 }).start();
  }, [index, position]);

  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
      style={{ flexDirection: "row", padding: PAD, borderRadius: 999, backgroundColor: colors.primarySoft }}
    >
      {segment ? (
        <Animated.View
          pointerEvents="none"
          style={{
            position: "absolute", top: PAD, bottom: PAD, left: PAD, width: segment, borderRadius: 999, backgroundColor: colors.primary,
            boxShadow: "0px 2px 8px rgba(10, 122, 106, 0.3)",
            transform: [{ translateX: position.interpolate({ inputRange: [0, Math.max(1, options.length - 1)], outputRange: [0, segment * Math.max(1, options.length - 1)] }) }],
          }}
        />
      ) : null}
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            onPress={() => { if (!selected) { haptic.select(); onChange(option.value); } }}
            android_ripple={{ color: "rgba(10, 122, 106, 0.15)", borderless: false }}
            style={{ flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", borderRadius: 999, overflow: "hidden", paddingHorizontal: 8 }}
          >
            <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: selected ? "700" : "600", color: selected ? "#ffffff" : colors.primaryDark }}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
