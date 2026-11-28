import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { DateTimePicker, Host } from "@expo/ui/jetpack-compose";
import { colors } from "../ui/theme";
import { haptic } from "../ui/haptics";
import { formatIsoDate, toIsoDate, type DateFieldProps } from "./date-field.types";

/** Calendrier Material 3 natif (Jetpack Compose), déplié à la demande. */
export function DateField({ label, value, onChange, maximumDate = new Date() }: DateFieldProps) {
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Pressable accessibilityRole="button" onPress={() => { haptic.tap(); setOpen((current) => !current); }} className="min-h-[52px] flex-row items-center justify-between gap-3">
        <Text className="text-[15px] font-semibold text-[#13302a]">{label}</Text>
        <Text className={`text-[14px] font-semibold ${value ? "text-[#075a51]" : "text-[#94a59f]"}`}>{value ? formatIsoDate(value) : "Choisir"}</Text>
      </Pressable>
      {open && (
        <View className="mb-2">
          <Host matchContents={{ vertical: true }} style={{ width: "100%" }}>
            <DateTimePicker
              initialDate={value ? `${value}T12:00:00.000Z` : null}
              variant="picker"
              showVariantToggle={false}
              displayedComponents="date"
              color={colors.primary}
              selectableDates={{ end: maximumDate }}
              onDateSelected={(date) => { if (!date) return; haptic.select(); onChange(toIsoDate(date)); setOpen(false); }}
            />
          </Host>
          {value ? <Pressable accessibilityRole="button" onPress={() => { onChange(null); setOpen(false); }} className="items-center py-2"><Text className="text-[14px] font-semibold text-[#667a73]">Effacer la date</Text></Pressable> : null}
        </View>
      )}
    </View>
  );
}
