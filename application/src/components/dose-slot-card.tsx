import { useState } from "react";
import { Text, View } from "react-native";
import { router } from "expo-router";
import { Button, Card, Icon, IconTile, Pill, isAndroid, type IconName } from "./ui/primitives";
import { haptic } from "./ui/haptics";
import { colors, tones, type Tone } from "./ui/theme";
import { doseLabel, isAnswerable, sendResponses, statusLabels, type Dose, type DoseSlot, type DoseStatus } from "../lib/doses";

export const statusTone: Record<DoseStatus, Tone> = {
  PENDING: "indigo", TAKEN: "primary", TAKEN_LATE: "accent", NOT_TAKEN: "danger", MISSED: "neutral", CANCELLED: "neutral",
};

/** Icône des puces de statut (Android). */
const statusIcon: Record<DoseStatus, IconName> = {
  PENDING: { ios: "clock.fill", android: "schedule", web: "schedule" },
  TAKEN: { ios: "checkmark.circle.fill", android: "check_circle", web: "check_circle" },
  TAKEN_LATE: { ios: "clock.fill", android: "history", web: "history" },
  NOT_TAKEN: { ios: "xmark.circle.fill", android: "cancel", web: "cancel" },
  MISSED: { ios: "exclamationmark.circle.fill", android: "error", web: "error" },
  CANCELLED: { ios: "xmark.circle.fill", android: "block", web: "block" },
};

/** Un horaire de prise : ses médicaments, leur statut, et les boutons de réponse quand il est l'heure. */
export function DoseSlotCard({ slot, dateLabel, onAnswered }: { slot: DoseSlot; dateLabel?: string; onAnswered: (error?: string) => void }) {
  const [busy, setBusy] = useState(false);
  const answerable = slot.doses.filter((dose) => isAnswerable(dose));
  const allDone = slot.doses.every((dose) => dose.status !== "PENDING" && dose.status !== "MISSED");
  const upcoming = !allDone && answerable.length === 0;

  async function takeAll() {
    setBusy(true);
    try {
      const result = await sendResponses(answerable.map((dose) => ({ doseId: dose.id, type: "TAKEN" })));
      const refused = result.results.find((item) => !item.ok);
      if (refused && !refused.ok) { haptic.warning(); onAnswered(refused.message); }
      else { haptic.success(); onAnswered(); }
    } catch (cause) {
      haptic.error();
      onAnswered(cause instanceof Error ? cause.message : "Impossible d’enregistrer la prise.");
    } finally {
      setBusy(false);
    }
  }

  // Android : bande de couleur à gauche (vert pris, rouge non pris, ambre à prendre, gris à venir).
  const missed = slot.doses.some((dose) => dose.status === "NOT_TAKEN" || dose.status === "MISSED");
  const stripe = allDone ? (missed ? tones.danger.fg : tones.primary.fg) : answerable.length ? "#e5a54b" : "#cfd8d4";

  return (
    <Card className={isAndroid ? "mb-3 overflow-hidden pl-5" : "mb-3"}>
      {isAndroid ? <View style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 5, backgroundColor: stripe }} /> : null}
      <View className="flex-row items-center gap-3">
        <View className={`items-center justify-center rounded-[16px] px-3.5 py-2.5 ${allDone ? "bg-[#e2f3ec]" : answerable.length ? "bg-[#0a7a6a]" : "bg-[#eef2f0]"}`}>
          <Text className={`text-[17px] font-bold ${allDone ? "text-[#075a51]" : answerable.length ? "text-white" : "text-[#13302a]"}`} style={{ fontVariant: ["tabular-nums"] }}>{slot.localTime}</Text>
        </View>
        <View className="flex-1">
          <Text className="text-[16px] font-bold text-[#13302a]">{slot.doses.length > 1 ? `${slot.doses.length} médicaments` : slot.doses[0]?.medication.brandName}</Text>
          <Text className="mt-0.5 text-[13px] capitalize text-[#5a7068]">{dateLabel ?? (allDone ? "Renseigné" : upcoming ? "À venir" : "C’est l’heure")}</Text>
        </View>
        {allDone ? <Icon name={{ ios: "checkmark.circle.fill", android: "check_circle", web: "check_circle" }} size={22} color={colors.primary} /> : null}
      </View>

      <View className="mt-3 gap-2.5 border-t border-[#edf2ef] pt-3">
        {slot.doses.map((dose) => <DoseLine key={dose.id} dose={dose} />)}
      </View>

      {answerable.length > 0 ? (
        <View className="mt-5 flex-row gap-2.5">
          <View className="flex-1"><Button title={answerable.length > 1 ? "J’ai tout pris" : "J’ai pris"} icon={{ ios: "checkmark", android: "check", web: "check" }} loading={busy} onPress={() => void takeAll()} /></View>
          <View className="flex-1"><Button title={answerable.length > 1 ? "Détailler" : "Pas pris"} variant="secondary" disabled={busy}
            onPress={() => router.push({ pathname: "/dose-response", params: { slot: slot.scheduledAt, action: answerable.length > 1 ? "open" : "not_taken" } })} /></View>
        </View>
      ) : null}
    </Card>
  );
}

function DoseLine({ dose }: { dose: Dose }) {
  return (
    <View className="flex-row items-center gap-3">
      <IconTile name={{ ios: "pills.fill", android: "medication", web: "medication" }} size={32} tone={statusTone[dose.status] === "neutral" ? "neutral" : "primary"} />
      <View className="flex-1">
        <Text className="text-[14px] font-semibold text-[#13302a]">{dose.medication.brandName}</Text>
        <Text className="text-[12px] text-[#5b6e67]">{doseLabel(dose)}{dose.instructions ? ` · ${dose.instructions}` : ""}</Text>
      </View>
      <View className="items-end gap-1">
        <Pill tone={statusTone[dose.status]} icon={statusIcon[dose.status]} label={`${statusLabels[dose.status]}${dose.status === "TAKEN_LATE" && dose.delayMinutes ? ` · +${dose.delayMinutes} min` : ""}`} />
        {dose.pendingSync ? <View className="flex-row items-center gap-1"><Icon name={{ ios: "icloud.and.arrow.up", android: "cloud_upload", web: "cloud_upload" }} size={12} color={colors.muted} /><Text className="text-[12px] text-[#5b6e67]">À envoyer</Text></View> : null}
      </View>
    </View>
  );
}
