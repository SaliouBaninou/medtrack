import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { getMyPatientId } from "../lib/doses";
import { cachedGet } from "../lib/offline-store";
import { resourcePaths } from "../lib/offline-resources";
import { Card, Icon, IconTile, SectionHeader } from "./ui/primitives";
import { colors } from "./ui/theme";

type LabRow = { type: "VIRAL_LOAD" | "CD4"; value: number | null; belowDetection: boolean; sampledOn: string };
type Status = "UNDETECTABLE" | "LOW_LEVEL" | "UNSUPPRESSED";
type HivLabs = {
  summary: {
    viralLoad: { latest: LabRow | null; status: Status | null; nextDueOn: string | null; overdue: boolean };
    cd4: { latest: LabRow | null };
  };
};

const dateLabel = (date: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
const number = new Intl.NumberFormat("fr-FR");

/** Ce que veut dire la charge virale, en mots simples, sans jamais inviter à modifier le traitement seul. */
const messages: Record<Status, { title: string; text: string; tone: "primary" | "accent" | "danger" }> = {
  UNDETECTABLE: { title: "Indétectable", text: "Votre traitement fonctionne bien. Continuez à le prendre chaque jour.", tone: "primary" },
  LOW_LEVEL: { title: "Virus faiblement présent", text: "Votre médecin en parlera avec vous. Continuez votre traitement chaque jour.", tone: "accent" },
  UNSUPPRESSED: { title: "Virus encore présent", text: "Votre médecin va en parler avec vous. Prendre chaque dose à l’heure est essentiel.", tone: "danger" },
};

/** Mes analyses : dernière charge virale, derniers CD4 et prochaine charge virale conseillée. Masqué s'il n'y a rien. */
export function HivLabsCard() {
  const [data, setData] = useState<HivLabs | null>(null);
  useFocusEffect(useCallback(() => {
    let current = true;
    void getMyPatientId().then((id) => cachedGet<HivLabs>(resourcePaths.hivLabs(id))).then((result) => { if (current) setData(result.data); }).catch(() => undefined);
    return () => { current = false; };
  }, []));
  if (!data) return null;
  const { viralLoad, cd4 } = data.summary;
  if (!viralLoad.latest && !cd4.latest && !viralLoad.nextDueOn) return null;
  const message = viralLoad.status ? messages[viralLoad.status] : null;
  const vlValue = viralLoad.latest ? (viralLoad.latest.belowDetection ? "Indétectable" : `${number.format(viralLoad.latest.value ?? 0)} copies/mL`) : null;

  return <>
    <SectionHeader title="Mes analyses" />
    <Card>
      {viralLoad.latest && message ? (
        <View className="flex-row gap-3">
          <IconTile name={{ ios: "testtube.2", android: "biotech", web: "biotech" }} tone={message.tone} size={44} />
          <View className="flex-1">
            <Text className="text-[13px] font-semibold text-[#667a73]">Charge virale · {dateLabel(viralLoad.latest.sampledOn)}</Text>
            <Text className="mt-0.5 text-[18px] font-bold text-[#13302a]">{message.title}</Text>
            {vlValue !== "Indétectable" ? <Text className="text-[13px] text-[#667a73]">{vlValue}</Text> : null}
            <Text className="mt-1 text-[14px] leading-[19px] text-[#13302a]">{message.text}</Text>
          </View>
        </View>
      ) : <Text className="text-[14px] text-[#667a73]">Pas encore de charge virale enregistrée.</Text>}

      {cd4.latest?.value != null ? (
        <View className="mt-4 flex-row items-center justify-between border-t border-[#e3ebe7] pt-3">
          <Text className="text-[14px] text-[#13302a]">Défenses immunitaires (CD4)</Text>
          <Text className="text-[14px] font-semibold text-[#13302a]">{number.format(cd4.latest.value)} /µL</Text>
        </View>
      ) : null}

      {viralLoad.nextDueOn ? (
        <View className="mt-3 flex-row items-center gap-2 rounded-[14px] p-3" style={{ backgroundColor: viralLoad.overdue ? colors.accentSoft : colors.primarySoft }}>
          <Icon name={{ ios: "calendar", android: "event", web: "event" }} size={14} color={viralLoad.overdue ? colors.accent : colors.primaryDark} />
          <Text className="flex-1 text-[13px] text-[#13302a]">
            {viralLoad.overdue ? "Prochaine charge virale : à faire dès que possible, parlez-en à votre médecin." : `Prochaine charge virale conseillée vers le ${dateLabel(viralLoad.nextDueOn)}.`}
          </Text>
        </View>
      ) : null}
    </Card>
  </>;
}
