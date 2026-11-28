import { Switch, Text, View } from "react-native";
import { haptic } from "./ui/haptics";
import { cardShadow } from "./ui/primitives";
import { colors } from "./ui/theme";
import type { ConsentTexts } from "../lib/privacy";

/**
 * Les consentements, acceptés séparément (F39) : le suivi médical (obligatoire), les études anonymisées et l’assistant d’IA
 * de l’équipe soignante (facultatifs).
 * Interrupteurs natifs ; le texte complet est affiché sous chaque titre.
 */
export function ConsentChoices({ texts, care, research, aiAssist, onCareChange, onResearchChange, onAiAssistChange }: {
  texts: ConsentTexts["texts"];
  care: boolean;
  research: boolean;
  aiAssist: boolean;
  onCareChange: (value: boolean) => void;
  onResearchChange: (value: boolean) => void;
  onAiAssistChange: (value: boolean) => void;
}) {
  const rows = [
    { key: "CARE", text: texts.CARE, value: care, onChange: onCareChange },
    { key: "RESEARCH", text: texts.RESEARCH, value: research, onChange: onResearchChange },
    // Absent d'un serveur antérieur à la v3 du texte.
    ...(texts.AI_ASSIST ? [{ key: "AI_ASSIST", text: texts.AI_ASSIST, value: aiAssist, onChange: onAiAssistChange }] : []),
  ];
  return (
    <View className="gap-3">
      {rows.map(({ key, text, value, onChange }) => (
        <View key={key} className="rounded-[18px] bg-white p-4" style={cardShadow}>
          <View className="flex-row items-center gap-3">
            <View className="flex-1">
              <Text className="text-[15px] font-bold text-[#13302a]">{text.title}</Text>
              <Text className={`mt-0.5 text-[12px] font-semibold ${text.required ? "text-[#b54708]" : "text-[#5b6e67]"}`}>{text.required ? "Obligatoire" : "Facultatif · modifiable à tout moment"}</Text>
            </View>
            <Switch value={value} accessibilityLabel={text.title} trackColor={{ true: colors.primary, false: "#d5ddd9" }}
              onValueChange={(next) => { haptic.select(); onChange(next); }} />
          </View>
          <Text className="mt-2 text-[13px] leading-[19px] text-[#53665f]">{text.body}</Text>
        </View>
      ))}
    </View>
  );
}
