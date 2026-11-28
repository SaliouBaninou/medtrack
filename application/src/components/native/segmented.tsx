import { Pressable, Text, View } from "react-native";
import type { SegmentedProps } from "./segmented.types";

/** Repli web : les contrôles natifs SwiftUI / Compose n'existent que sur iOS et Android. */
export function Segmented<T extends string>({ options, value, onChange, accessibilityLabel }: SegmentedProps<T>) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel} className="flex-row rounded-[12px] bg-[#e6ece9] p-1">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable key={option.value} accessibilityRole="radio" accessibilityState={{ selected }} onPress={() => onChange(option.value)}
            className={`flex-1 items-center rounded-[9px] py-2 ${selected ? "bg-white" : ""}`}>
            <Text className={`text-[13px] font-semibold ${selected ? "text-[#13302a]" : "text-[#667a73]"}`}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
