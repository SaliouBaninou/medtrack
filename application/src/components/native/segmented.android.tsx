import { Host, SegmentedButton, SingleChoiceSegmentedButtonRow, Text } from "@expo/ui/jetpack-compose";
import { fillMaxWidth } from "@expo/ui/jetpack-compose/modifiers";
import { colors } from "../ui/theme";
import { haptic } from "../ui/haptics";
import type { SegmentedProps } from "./segmented.types";

/** Boutons segmentés Material 3 natifs (Jetpack Compose). */
export function Segmented<T extends string>({ options, value, onChange }: SegmentedProps<T>) {
  return (
    <Host matchContents={{ vertical: true }} style={{ width: "100%" }}>
      <SingleChoiceSegmentedButtonRow modifiers={[fillMaxWidth()]}>
        {options.map((option) => (
          <SegmentedButton
            key={option.value}
            selected={option.value === value}
            onClick={() => { haptic.select(); onChange(option.value); }}
            colors={{ activeContainerColor: colors.primarySoft, activeContentColor: colors.primaryDark, activeBorderColor: colors.primary }}
          >
            <SegmentedButton.Label><Text>{option.label}</Text></SegmentedButton.Label>
          </SegmentedButton>
        ))}
      </SingleChoiceSegmentedButtonRow>
    </Host>
  );
}
