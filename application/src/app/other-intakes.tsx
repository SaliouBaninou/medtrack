import { useCallback, useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { CachedNotice } from "../components/cached-notice";
import { Segmented } from "../components/native/segmented";
import { haptic } from "../components/ui/haptics";
import { Button, Icon, ListGroup, ListRow, Notice, Pill, SectionHeader, cardShadow } from "../components/ui/primitives";
import { colors } from "../components/ui/theme";
import { isUnreachable } from "../lib/api";
import {
  categoryHints, categoryLabels, declareIntake, fetchOtherIntakes, fetchSuggestions, frequencyLabels, stopIntake,
  type IntakeCategory, type IntakeFrequency, type IntakeSuggestion, type OtherIntake,
} from "../lib/other-intakes";

const CATEGORIES: IntakeCategory[] = ["PLANT", "SELF_MEDICATION", "SUPPLEMENT", "ALCOHOL", "OTHER"];
const categoryIcons = {
  PLANT: { ios: "leaf.fill", android: "eco", web: "eco" },
  SELF_MEDICATION: { ios: "pills.fill", android: "medication", web: "medication" },
  SUPPLEMENT: { ios: "capsule.fill", android: "nutrition", web: "nutrition" },
  ALCOHOL: { ios: "wineglass.fill", android: "wine_bar", web: "wine_bar" },
  OTHER: { ios: "ellipsis.circle.fill", android: "more_horiz", web: "more_horiz" },
} as const;
const errorText = (cause: unknown) =>
  isUnreachable(cause) ? "Pas de connexion : réessayez dès que possible." : cause instanceof Error ? cause.message : "Envoi impossible.";

/**
 * Ce que je prends en plus de mes ordonnances (plantes, automédication, compléments, alcool), en feuille native.
 * Le médecin est prévenu si une prise peut interagir avec le traitement ; le patient n'est jamais invité à arrêter seul.
 */
export default function OtherIntakesScreen() {
  const [intakes, setIntakes] = useState<OtherIntake[]>([]);
  const [attention, setAttention] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [category, setCategory] = useState<IntakeCategory>("PLANT");
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<IntakeSuggestion | null>(null);
  const [suggestions, setSuggestions] = useState<IntakeSuggestion[]>([]);
  const [frequency, setFrequency] = useState<IntakeFrequency>("DAILY");
  const [details, setDetails] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ attention: boolean; message: string } | null>(null);

  const reload = useCallback(() => {
    void fetchOtherIntakes().then((response) => {
      setIntakes(response.data.intakes);
      setAttention(response.data.analysis.message);
      setSavedAt(response.fromCache ? response.savedAt : null);
    }).catch(() => undefined);
  }, []);
  useEffect(reload, [reload]);

  // Suggestions de la base pendant la saisie (300 ms après la dernière frappe) : une prise reconnue peut être analysée.
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      void fetchSuggestions(category, picked ? "" : name).then((items) => { if (current) setSuggestions(items); }).catch(() => { if (current) setSuggestions([]); });
    }, 300);
    return () => { current = false; clearTimeout(timer); };
  }, [category, name, picked]);

  async function submit() {
    setSaving(true); setError(null);
    try {
      const response = await declareIntake({
        category, name: name.trim(), frequency, ...(details.trim() ? { details: details.trim() } : {}),
        ...(picked ? { ingredientId: picked.ingredientId, medicationId: picked.medicationId } : {}),
      });
      if (response.attention) haptic.warning(); else haptic.success();
      setResult({ attention: response.attention, message: response.message });
      setName(""); setPicked(null); setDetails(""); setFrequency("DAILY");
      reload();
    } catch (cause) {
      haptic.error();
      setError(errorText(cause));
    } finally {
      setSaving(false);
    }
  }

  const confirmStop = (intake: OtherIntake) => Alert.alert("Vous ne prenez plus « " + intake.name + " » ?", "Votre médecin verra que vous avez arrêté.", [
    { text: "Annuler", style: "cancel" },
    { text: "Je ne le prends plus", onPress: () => void stopIntake(intake.id).then(() => { haptic.success(); reload(); }).catch((cause: unknown) => Alert.alert("Action impossible", errorText(cause))) },
  ]);

  const active = intakes.filter((intake) => !intake.stoppedOn);
  const list = suggestions.filter((item) => !picked || item.label !== picked.label).slice(0, 8);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} keyboardShouldPersistTaps="handled" contentContainerClassName="px-4 pb-10 pt-7">
      <View className="mx-auto w-full max-w-[560px]">
        <View className="flex-row items-start justify-between gap-3">
          <View className="flex-1">
            <Text className="text-[13px] font-semibold uppercase tracking-[0.6px] text-[#5a7068]">En plus de mes ordonnances</Text>
            <Text className="mt-1 text-[26px] font-bold leading-[32px] text-[#13302a]">Ce que je prends en plus</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Fermer" hitSlop={12} onPress={() => router.back()} className="h-10 w-10 items-center justify-center rounded-[14px] bg-[#edf2ef]">
            <Icon name={{ ios: "xmark", android: "close", web: "close" }} size={14} color={colors.muted} />
          </Pressable>
        </View>

        <View className="mt-4"><CachedNotice savedAt={savedAt} /></View>
        <Notice tone="primary" icon={{ ios: "info.circle.fill", android: "info", web: "info" }}>
          Certaines plantes, certains médicaments ou l’alcool peuvent changer l’effet de votre traitement. Dites-le sans crainte : ce n’est pas un reproche, cela aide votre médecin à vous soigner.
        </Notice>
        {attention ? <View className="mt-3"><Notice tone="danger" icon={{ ios: "exclamationmark.triangle.fill", android: "warning", web: "warning" }} title="À signaler à votre médecin">{attention}</Notice></View> : null}

        {active.length > 0 && <>
          <SectionHeader title="En ce moment" />
          <ListGroup footer="Touchez une ligne si vous ne la prenez plus.">
            {active.map((intake, index) => <ListRow key={intake.id} last={index === active.length - 1} onPress={() => confirmStop(intake)}
              icon={categoryIcons[intake.category]} tone={intake.attention ? "danger" : "primary"}
              title={intake.name} subtitle={`${categoryLabels[intake.category]} · ${frequencyLabels[intake.frequency]}${intake.details ? `\n${intake.details}` : ""}`}
              value={intake.attention ? <Pill tone="danger" label="À signaler" /> : undefined} />)}
          </ListGroup>
        </>}

        <SectionHeader title="Ajouter" />
        <View className="rounded-[24px] bg-white p-5" style={[cardShadow, { borderWidth: 1, borderColor: "#f0f4f2" }]}>
          {result ? (
            <View className="mb-4"><Notice tone={result.attention ? "danger" : "primary"} icon={result.attention ? { ios: "exclamationmark.triangle.fill", android: "warning", web: "warning" } : { ios: "checkmark.circle.fill", android: "check_circle", web: "check_circle" }}>{result.message}</Notice></View>
          ) : null}

          <Text className="mb-2 text-[13px] font-semibold text-[#5b6e67]">Qu’est-ce que c’est ?</Text>
          <View className="flex-row flex-wrap gap-2">
            {CATEGORIES.map((item) => {
              const selected = item === category;
              return <Pressable key={item} accessibilityRole="radio" accessibilityState={{ selected }} onPress={() => { haptic.select(); setCategory(item); setPicked(null); setResult(null); }}
                className={`flex-row items-center gap-1.5 rounded-[14px] px-4 py-2.5 ${selected ? "bg-[#0a7a6a]" : "bg-[#eef2f0]"}`}>
                <Icon name={categoryIcons[item]} size={13} color={selected ? "#ffffff" : colors.muted} />
                <Text className={`text-[13px] font-semibold ${selected ? "text-white" : "text-[#13302a]"}`}>{categoryLabels[item]}</Text>
              </Pressable>;
            })}
          </View>
          <Text className="mt-2 text-[12px] text-[#5b6e67]">{categoryHints[category]}</Text>

          <TextInput value={name} onChangeText={(value) => { setName(value); setPicked(null); setResult(null); }} maxLength={255} autoCorrect={false}
            placeholder={category === "SELF_MEDICATION" ? "Nom du médicament" : "Nom du produit"} placeholderTextColor={colors.faint} accessibilityLabel="Nom"
            className="mt-4 rounded-[14px] bg-[#f2f6f4] px-3.5 py-3 text-[15px] text-[#13302a]" />
          {picked ? (
            <View className="mt-2 flex-row items-center gap-1.5">
              <Icon name={{ ios: "checkmark.seal.fill", android: "verified", web: "verified" }} size={13} color={colors.primary} />
              <Text className="text-[12px] font-semibold text-[#075a51]">Reconnu : votre médecin pourra vérifier les interactions</Text>
            </View>
          ) : list.length > 0 ? (
            <View className="mt-2 flex-row flex-wrap gap-1.5">
              {list.map((item) => <Pressable key={`${item.ingredientId ?? ""}${item.medicationId ?? ""}`} accessibilityRole="button" accessibilityHint={item.detail ?? undefined}
                onPress={() => { haptic.select(); setPicked(item); setName(item.label); }} className="rounded-[12px] border border-[#cfdcd6] px-3 py-1.5">
                <Text className="text-[13px] text-[#13302a]">{item.label}</Text>
              </Pressable>)}
            </View>
          ) : null}

          <Text className="mb-2 mt-4 text-[13px] font-semibold text-[#5b6e67]">À quelle fréquence ?</Text>
          <Segmented<IntakeFrequency> accessibilityLabel="Fréquence" value={frequency} onChange={setFrequency}
            options={[{ value: "DAILY", label: "Chaque jour" }, { value: "WEEKLY", label: "Chaque semaine" }, { value: "OCCASIONAL", label: "Parfois" }]} />

          <TextInput value={details} onChangeText={setDetails} multiline textAlignVertical="top" maxLength={1000}
            placeholder="Précisions (facultatif) : quantité, pourquoi vous le prenez…" placeholderTextColor={colors.faint} accessibilityLabel="Précisions"
            className="mt-4 min-h-[90px] rounded-[14px] bg-[#f2f6f4] px-3.5 py-3 text-[15px] text-[#13302a]" />

          {error ? <View className="mt-3"><Notice tone="danger" icon={{ ios: "exclamationmark.circle.fill", android: "error", web: "error" }}>{error}</Notice></View> : null}
          <View className="mt-4">
            <Button title="Enregistrer" icon={{ ios: "plus", android: "add", web: "add" }} loading={saving} disabled={name.trim().length < 2} onPress={() => void submit()} />
          </View>
        </View>
      </View>
    </ScrollView>
  );
}
