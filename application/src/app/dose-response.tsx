import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Segmented } from "../components/native/segmented";
import { haptic } from "../components/ui/haptics";
import { Button, Icon, IconTile, LoadingState, Notice, Pill, cardShadow } from "../components/ui/primitives";
import { colors } from "../components/ui/theme";
import { statusTone } from "../components/dose-slot-card";
import { rescheduleDoseAlarms } from "../lib/dose-alarms";
import { updateDoseBadge } from "../lib/dose-badge";
import { doseLabel, fetchPlanning, isAnswerable, reasonLabels, sendResponses, statusLabels, type Dose, type DoseResponse, type ReasonCode } from "../lib/doses";

type Answer = "TAKEN" | "NOT_TAKEN";
type Choice = { type: Answer; reasons: ReasonCode[]; other: string };
const reasonCodes = Object.keys(reasonLabels) as ReasonCode[];

/**
 * Réponse à une alarme (F11 à F13), présentée en feuille native : pour tous les médicaments de l'horaire
 * ou un par un, avec les motifs d'une non-prise.
 */
export default function DoseResponseScreen() {
  const { slot, action } = useLocalSearchParams<{ slot: string; action?: "taken" | "not_taken" | "open" }>();
  const [doses, setDoses] = useState<Dose[]>([]);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // Prise non prise pour « effet indésirable » : on propose ensuite de le décrire au médecin.
  const [sideEffectDoseId, setSideEffectDoseId] = useState<string | null>(null);
  const autoSubmitted = useRef(false);

  const submit = useCallback(async (selected: Dose[], current: Record<string, Choice>) => {
    const responses: DoseResponse[] = selected.map((dose) => {
      const choice = current[dose.id]!;
      return choice.type === "TAKEN"
        ? { doseId: dose.id, type: "TAKEN", source: action === "taken" ? "NOTIFICATION" : "APP" }
        : { doseId: dose.id, type: "NOT_TAKEN", reasons: choice.reasons.map((code) => code === "OTHER" ? { code, detail: choice.other.trim() } : { code }) };
    });
    setSaving(true); setError(null);
    try {
      const result = await sendResponses(responses);
      const refused = result.results.filter((item) => !item.ok);
      const planning = await fetchPlanning().catch(() => null);
      if (planning) {
        updateDoseBadge(planning.doses);
        void rescheduleDoseAlarms(planning.doses).catch(() => undefined);
        setDoses(planning.doses.filter((dose) => dose.scheduledAt === slot));
      }
      if (refused.length) {
        haptic.warning();
        setError(refused.map((item) => !item.ok ? item.message : "").join("\n"));
      } else {
        haptic.success();
        setSideEffectDoseId(selected.find((dose) => current[dose.id]?.type === "NOT_TAKEN" && current[dose.id]?.reasons.includes("SIDE_EFFECT"))?.id ?? null);
        setDone(result.queued
          ? "Réponse gardée sur le téléphone. Elle sera envoyée dès le retour du réseau."
          : responses.some((response) => response.type === "NOT_TAKEN") ? "Merci, votre médecin verra votre réponse." : "C’est noté. Bonne journée !");
      }
    } catch (cause) {
      haptic.error();
      setError(cause instanceof Error ? cause.message : "Impossible d’envoyer votre réponse. Vérifiez votre connexion.");
    } finally {
      setSaving(false);
    }
  }, [action, slot]);

  useEffect(() => {
    let active = true;
    void fetchPlanning().then((planning) => {
      if (!active) return;
      const slotDoses = planning.doses.filter((dose) => dose.scheduledAt === slot);
      const initial: Record<string, Choice> = Object.fromEntries(slotDoses.map((dose) => [dose.id, { type: action === "not_taken" ? "NOT_TAKEN" : "TAKEN", reasons: [], other: "" }]));
      setDoses(slotDoses); setChoices(initial); setLoading(false);
      // « J'ai pris » depuis la notification : enregistré directement, sans autre question.
      const answerable = slotDoses.filter((dose) => isAnswerable(dose));
      if (action === "taken" && answerable.length && !autoSubmitted.current) {
        autoSubmitted.current = true;
        void submit(answerable, initial);
      }
    }).catch((cause: unknown) => {
      if (!active) return;
      setError(cause instanceof Error ? cause.message : "Impossible de charger cette prise.");
      setLoading(false);
    });
    return () => { active = false; };
  }, [action, slot, submit]);

  const answerable = doses.filter((dose) => isAnswerable(dose));
  const update = (id: string, change: Partial<Choice>) => setChoices((current) => ({ ...current, [id]: { ...current[id]!, ...change } }));
  const invalid = answerable.some((dose) => {
    const choice = choices[dose.id];
    return !choice || (choice.type === "NOT_TAKEN" && (choice.reasons.length === 0 || (choice.reasons.includes("OTHER") && choice.other.trim().length < 2)));
  });
  const time = doses[0]?.localTime ?? "";

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} keyboardShouldPersistTaps="handled" contentContainerClassName="px-4 pb-10 pt-7" nestedScrollEnabled>
      <View className="mx-auto w-full max-w-[560px]">
        <View className="flex-row items-start justify-between gap-3">
          <View className="flex-1">
            <Text className="text-[13px] font-semibold uppercase tracking-[0.6px] text-[#5a7068]">{time ? `Prise de ${time}` : "Prise"}</Text>
            <Text className="mt-1 text-[26px] font-bold leading-[32px] text-[#13302a]">{done ? "Réponse enregistrée" : "Avez-vous pris votre traitement ?"}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Fermer" hitSlop={12} onPress={() => router.back()} className="h-10 w-10 items-center justify-center rounded-[14px] bg-[#edf2ef]">
            <Icon name={{ ios: "xmark", android: "close", web: "close" }} size={14} color={colors.muted} />
          </Pressable>
        </View>

        {loading ? <LoadingState label="Chargement de la prise…" rows={2} />
          : done ? (
            <View className="mt-6 items-center rounded-[24px] bg-white p-7" style={[cardShadow, { borderWidth: 1, borderColor: "#f0f4f2" }]}>
              <IconTile name={{ ios: "checkmark", android: "check", web: "check" }} size={64} />
              <Text className="mt-4 text-center text-[17px] font-bold text-[#13302a]">{done}</Text>
              <View className="mt-4 w-full gap-2">
                {doses.map((dose) => <View key={dose.id} className="flex-row items-center justify-between"><Text className="text-[14px] text-[#13302a]">{dose.medication.brandName}</Text><Pill tone={statusTone[dose.status]} label={statusLabels[dose.status]} /></View>)}
              </View>
              {sideEffectDoseId ? (
                <View className="mt-6 w-full gap-2">
                  <Button title="Décrire l’effet indésirable" icon={{ ios: "square.and.pencil", android: "edit_note", web: "edit_note" }} onPress={() => router.replace({ pathname: "/side-effect", params: { doseId: sideEffectDoseId } })} />
                  <Button title="Plus tard" variant="plain" onPress={() => router.back()} />
                </View>
              ) : <View className="mt-6 w-full"><Button title="Fermer" onPress={() => router.back()} /></View>}
            </View>
          ) : (
            <>
              {doses.length === 0 && <View className="mt-5"><Notice tone="neutral" icon={{ ios: "info.circle.fill", android: "info", web: "info" }}>Cette prise n’existe plus : votre traitement a peut-être été modifié par votre médecin.</Notice></View>}
              {doses.map((dose) => {
                const choice = choices[dose.id];
                const open = isAnswerable(dose) && choice;
                return (
                  <View key={dose.id} className="mt-4 rounded-[24px] bg-white p-4" style={[cardShadow, { borderWidth: 1, borderColor: "#f0f4f2" }]}>
                    <View className="flex-row items-center gap-3">
                      <IconTile name={{ ios: "pills.fill", android: "medication", web: "medication" }} size={40} />
                      <View className="flex-1">
                        <Text className="text-[16px] font-bold text-[#13302a]">{dose.medication.brandName}</Text>
                        <Text className="text-[13px] text-[#5b6e67]">{doseLabel(dose)}{dose.instructions ? ` · ${dose.instructions}` : ""}</Text>
                      </View>
                      {!open ? <Pill tone={statusTone[dose.status]} label={dose.status === "PENDING" ? "Trop tôt" : statusLabels[dose.status]} /> : null}
                    </View>

                    {open ? <>
                      <View className="mt-4">
                        <Segmented<Answer> accessibilityLabel={`Réponse pour ${dose.medication.brandName}`} value={choice.type} onChange={(type) => update(dose.id, { type })}
                          options={[{ value: "TAKEN", label: "Pris" }, { value: "NOT_TAKEN", label: "Pas pris" }]} />
                      </View>
                      {choice.type === "NOT_TAKEN" && (
                        <View className="mt-4">
                          <Text className="mb-2.5 text-[14px] font-semibold text-[#13302a]">Pourquoi ? <Text className="font-normal text-[#5b6e67]">Plusieurs choix possibles.</Text></Text>
                          <View className="flex-row flex-wrap gap-2">
                            {reasonCodes.map((code) => {
                              const selected = choice.reasons.includes(code);
                              return (
                                <Pressable key={code} accessibilityRole="checkbox" accessibilityState={{ checked: selected }}
                                  onPress={() => { haptic.select(); update(dose.id, { reasons: selected ? choice.reasons.filter((item) => item !== code) : [...choice.reasons, code] }); }}
                                  className={`flex-row items-center gap-1.5 rounded-[14px] px-4 py-2.5 ${selected ? "bg-[#0a7a6a]" : "bg-[#eef2f0]"}`}>
                                  {selected ? <Icon name={{ ios: "checkmark", android: "check", web: "check" }} size={11} color="#ffffff" /> : null}
                                  <Text className={`text-[13px] font-semibold ${selected ? "text-white" : "text-[#13302a]"}`}>{reasonLabels[code]}</Text>
                                </Pressable>
                              );
                            })}
                          </View>
                          {choice.reasons.includes("OTHER") && <TextInput value={choice.other} onChangeText={(other) => update(dose.id, { other })} placeholder="Précisez la raison" placeholderTextColor={colors.faint} accessibilityLabel="Autre raison"
                            className="mt-3 min-h-[48px] rounded-[14px] bg-[#f2f6f4] px-3.5 text-[15px] text-[#13302a]" />}
                          {choice.reasons.includes("SIDE_EFFECT") && <View className="mt-3"><Notice tone="accent" icon={{ ios: "cross.case.fill", android: "emergency", web: "emergency" }}>Votre médecin verra ce motif. En cas de réaction grave, appelez immédiatement les urgences.</Notice></View>}
                        </View>
                      )}
                    </> : null}
                  </View>
                );
              })}

              {error ? <View className="mt-4"><Notice tone="danger" icon={{ ios: "exclamationmark.circle.fill", android: "error", web: "error" }}>{error}</Notice></View> : null}
              {answerable.length > 0 && (
                <View className="mt-6">
                  <Button title="Envoyer ma réponse" icon={{ ios: "paperplane.fill", android: "send", web: "send" }} loading={saving} disabled={invalid} onPress={() => void submit(answerable, choices)} />
                  {invalid ? <Text className="mt-2 text-center text-[12px] text-[#5b6e67]">Choisissez au moins un motif pour chaque médicament non pris.</Text> : null}
                </View>
              )}
            </>
          )}
      </View>
    </ScrollView>
  );
}
