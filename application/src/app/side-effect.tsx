import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { DateField } from "../components/native/date-field";
import { Segmented } from "../components/native/segmented";
import { haptic } from "../components/ui/haptics";
import { Button, Icon, IconTile, ListGroup, ListRow, Notice, Pill, SectionHeader, cardShadow } from "../components/ui/primitives";
import { colors } from "../components/ui/theme";
import { isUnreachable, postApi } from "../lib/api";
import { cachedGet } from "../lib/offline-store";
import { resourcePaths } from "../lib/offline-resources";
import { fetchPlanning, getMyPatientId } from "../lib/doses";

type Severity = "MILD" | "MODERATE" | "SEVERE";
type Report = { id: string; description: string; severity: Severity; status: "NEW" | "REVIEWED"; medicationName: string | null; doctorNote: string | null; createdAt: string };
type MedicationChoice = { id: string; name: string };

const severityLabels: Record<Severity, string> = { MILD: "Léger", MODERATE: "Modéré", SEVERE: "Sévère" };
const fetchReports = async () => {
  const patientId = await getMyPatientId();
  return (await cachedGet<{ reports: Report[] }>(resourcePaths.sideEffects(patientId))).data.reports;
};
const dateLabel = (value: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(value));

/**
 * Déclaration d'un effet indésirable (F18), en feuille native. Ouverte depuis une non-prise « effet indésirable »
 * (avec la prise concernée) ou depuis l'onglet Traitement (le patient choisit le médicament).
 */
export default function SideEffectScreen() {
  const { doseId, medicationId: initialMedication } = useLocalSearchParams<{ doseId?: string; medicationId?: string }>();
  const [medications, setMedications] = useState<MedicationChoice[]>([]);
  const [medicationId, setMedicationId] = useState<string | null>(initialMedication ?? null);
  const [description, setDescription] = useState("");
  const [severity, setSeverity] = useState<Severity>("MILD");
  const [startedOn, setStartedOn] = useState<string | null>(null);
  const [reports, setReports] = useState<Report[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const refreshReports = useCallback(() => {
    // Hors ligne : la liste reste telle quelle.
    void fetchReports().then(setReports).catch(() => undefined);
  }, []);

  useEffect(() => {
    refreshReports();
    // Médicaments du planning en cours, pour choisir celui qui est en cause.
    void fetchPlanning().then((planning) => {
      const unique = new Map(planning.doses.map((dose) => [dose.medication.id, dose.medication.brandName]));
      setMedications([...unique].map(([id, name]) => ({ id, name })));
    }).catch(() => undefined);
  }, [refreshReports]);

  async function submit() {
    setSaving(true); setError(null);
    try {
      const patientId = await getMyPatientId();
      await postApi(`patients/${patientId}/side-effects`, {
        description: description.trim(), severity,
        ...(doseId ? { doseId } : medicationId ? { medicationId } : {}),
        ...(startedOn ? { startedOn } : {}),
      });
      haptic.success();
      setDone(true);
      refreshReports();
    } catch (cause) {
      haptic.error();
      setError(isUnreachable(cause) ? "Pas de connexion : la déclaration n’a pas pu être envoyée. Réessayez dès que possible." : cause instanceof Error ? cause.message : "Envoi impossible.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} keyboardShouldPersistTaps="handled" contentContainerClassName="px-4 pb-10 pt-7" nestedScrollEnabled>
      <View className="mx-auto w-full max-w-[560px]">
        <View className="flex-row items-start justify-between gap-3">
          <View className="flex-1">
            <Text className="text-[13px] font-semibold uppercase tracking-[0.6px] text-[#5a7068]">Effet indésirable</Text>
            <Text className="mt-1 text-[26px] font-bold leading-[32px] text-[#13302a]">{done ? "Déclaration envoyée" : "Que ressentez-vous ?"}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Fermer" hitSlop={12} onPress={() => router.back()} className="h-10 w-10 items-center justify-center rounded-[14px] bg-[#edf2ef]">
            <Icon name={{ ios: "xmark", android: "close", web: "close" }} size={14} color={colors.muted} />
          </Pressable>
        </View>

        <View className="mt-4">
          <Notice tone="danger" icon={{ ios: "cross.case.fill", android: "emergency", web: "emergency" }}>En cas de gêne respiratoire, de gonflement du visage ou de malaise, appelez immédiatement les urgences.</Notice>
        </View>

        {done ? (
          <View className="mt-5 items-center rounded-[24px] bg-white p-7" style={[cardShadow, { borderWidth: 1, borderColor: "#f0f4f2" }]}>
            <IconTile name={{ ios: "checkmark", android: "check", web: "check" }} size={64} />
            <Text className="mt-4 text-center text-[16px] font-bold text-[#13302a]">Votre médecin a été prévenu.</Text>
            <Text className="mt-1 text-center text-[14px] text-[#5b6e67]">N’arrêtez pas votre traitement sans son avis.</Text>
            <View className="mt-5 w-full"><Button title="Fermer" onPress={() => router.back()} /></View>
          </View>
        ) : (
          <View className="mt-5 rounded-[24px] bg-white p-5" style={[cardShadow, { borderWidth: 1, borderColor: "#f0f4f2" }]}>
            {!doseId && medications.length > 0 && <>
              <Text className="mb-2 text-[13px] font-semibold text-[#5b6e67]">Médicament concerné</Text>
              <View className="mb-4 flex-row flex-wrap gap-2">
                {[{ id: "", name: "Je ne sais pas" }, ...medications].map((item) => {
                  const selected = (medicationId ?? "") === item.id;
                  return <Pressable key={item.id || "unknown"} accessibilityRole="radio" accessibilityState={{ selected }} onPress={() => { haptic.select(); setMedicationId(item.id || null); }}
                    className={`rounded-[14px] px-4 py-2.5 ${selected ? "bg-[#0a7a6a]" : "bg-[#eef2f0]"}`}>
                    <Text className={`text-[13px] font-semibold ${selected ? "text-white" : "text-[#13302a]"}`}>{item.name}</Text>
                  </Pressable>;
                })}
              </View>
            </>}

            <Text className="mb-2.5 text-[13px] font-semibold text-[#5b6e67]">Gravité ressentie</Text>
            <Segmented<Severity> accessibilityLabel="Gravité" value={severity} onChange={setSeverity}
              options={[{ value: "MILD", label: "Léger" }, { value: "MODERATE", label: "Modéré" }, { value: "SEVERE", label: "Sévère" }]} />

            <TextInput value={description} onChangeText={setDescription} multiline textAlignVertical="top" maxLength={2000}
              placeholder="Décrivez ce que vous ressentez : nausées, vertiges, éruption…" placeholderTextColor={colors.faint} accessibilityLabel="Description"
              className="mt-4 min-h-[120px] rounded-[14px] bg-[#f2f6f4] px-3.5 py-3 text-[15px] text-[#13302a]" />
            <View className="mt-1 border-b border-[#e3ebe7]"><DateField label="Depuis le" value={startedOn} onChange={setStartedOn} /></View>

            {error ? <View className="mt-3"><Notice tone="danger" icon={{ ios: "exclamationmark.circle.fill", android: "error", web: "error" }}>{error}</Notice></View> : null}
            <View className="mt-4">
              <Button title="Envoyer à mon médecin" icon={{ ios: "paperplane.fill", android: "send", web: "send" }} loading={saving} disabled={description.trim().length < 3} onPress={() => void submit()} />
            </View>
          </View>
        )}

        {reports.length > 0 && <>
          <SectionHeader title="Mes déclarations" />
          <ListGroup>
            {reports.slice(0, 10).map((report, index) => <ListRow key={report.id} last={index === Math.min(reports.length, 10) - 1}
              icon={{ ios: "pills.fill", android: "medication", web: "medication" }} tone={report.severity === "SEVERE" ? "danger" : "accent"}
              title={`${report.medicationName ?? "Médicament non précisé"} · ${severityLabels[report.severity]}`}
              subtitle={`${dateLabel(report.createdAt)} · ${report.description}${report.doctorNote ? `\nMédecin : ${report.doctorNote}` : ""}`}
              value={<Pill tone={report.status === "REVIEWED" ? "primary" : "neutral"} label={report.status === "REVIEWED" ? "Vu" : "Envoyé"} />} />)}
          </ListGroup>
        </>}
      </View>
    </ScrollView>
  );
}
