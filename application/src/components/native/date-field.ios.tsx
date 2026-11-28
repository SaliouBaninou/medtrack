import { Pressable, Text, View } from "react-native";
import { DatePicker, Host } from "@expo/ui/swift-ui";
import { datePickerStyle, environment, tint } from "@expo/ui/swift-ui/modifiers";
import { colors } from "../ui/theme";
import { haptic } from "../ui/haptics";
import { fromIsoDate, toIsoDate, type DateFieldProps } from "./date-field.types";

/** Sélecteur de date SwiftUI compact (bulle native qui ouvre le calendrier). */
export function DateField({ label, value, onChange, maximumDate = new Date() }: DateFieldProps) {
  return (
    <View className="min-h-[52px] flex-row items-center justify-between gap-3">
      <Text className="text-[15px] font-semibold text-[#13302a]">{label}</Text>
      {value ? (
        <View className="flex-row items-center gap-2">
          <Host matchContents>
            <DatePicker
              selection={fromIsoDate(value)}
              displayedComponents={["date"]}
              range={{ end: maximumDate }}
              onDateChange={(date) => { haptic.select(); onChange(toIsoDate(date)); }}
              modifiers={[datePickerStyle("compact"), environment("locale", "fr_FR"), tint(colors.primary)]}
            />
          </Host>
          <Pressable accessibilityRole="button" accessibilityLabel="Effacer la date" hitSlop={10} onPress={() => onChange(null)}>
            <Text className="text-[13px] font-semibold text-[#5b6e67]">Effacer</Text>
          </Pressable>
        </View>
      ) : (
        <Pressable accessibilityRole="button" onPress={() => { haptic.tap(); onChange(toIsoDate(maximumDate)); }} className="rounded-full bg-[#e2f3ec] px-3 py-1.5">
          <Text className="text-[14px] font-semibold text-[#075a51]">Choisir</Text>
        </Pressable>
      )}
    </View>
  );
}
