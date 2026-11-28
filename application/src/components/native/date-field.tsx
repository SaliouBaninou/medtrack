import { Text, TextInput, View } from "react-native";
import type { DateFieldProps } from "./date-field.types";

/** Repli web : saisie AAAA-MM-JJ. */
export function DateField({ label, value, onChange }: DateFieldProps) {
  return (
    <View className="min-h-[52px] flex-row items-center justify-between gap-3">
      <Text className="text-[15px] font-semibold text-[#13302a]">{label}</Text>
      <TextInput value={value ?? ""} onChangeText={(text) => onChange(/^\d{4}-\d{2}-\d{2}$/.test(text) ? text : text || null)} placeholder="AAAA-MM-JJ" accessibilityLabel={label} className="min-w-[130px] text-right text-[14px] text-[#13302a]" />
    </View>
  );
}
