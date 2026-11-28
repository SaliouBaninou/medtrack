import { Host, Picker, Text } from "@expo/ui/swift-ui";
import { pickerStyle, tag, tint } from "@expo/ui/swift-ui/modifiers";
import { colors } from "../ui/theme";
import { haptic } from "../ui/haptics";
import type { SegmentedProps } from "./segmented.types";

/** Contrôle segmenté SwiftUI natif. */
export function Segmented<T extends string>({ options, value, onChange, accessibilityLabel }: SegmentedProps<T>) {
  return (
    <Host matchContents={{ vertical: true }} style={{ width: "100%" }}>
      <Picker
        label={accessibilityLabel ?? ""}
        selection={value}
        onSelectionChange={(selection: T) => { haptic.select(); onChange(selection); }}
        modifiers={[pickerStyle("segmented"), tint(colors.primary)]}
      >
        {options.map((option) => <Text key={option.value} modifiers={[tag(option.value)]}>{option.label}</Text>)}
      </Picker>
    </Host>
  );
}
