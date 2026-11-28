import { useCallback, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { ApiError, isUnreachable, postApi } from "../../../lib/api";
import { getMyPatientId } from "../../../lib/doses";
import { cachedGet } from "../../../lib/offline-store";
import { resourcePaths } from "../../../lib/offline-resources";
import { CachedNotice } from "../../../components/cached-notice";
import { Columns, useResponsive } from "../../../components/ui/responsive";
import { DateField } from "../../../components/native/date-field";
import { haptic } from "../../../components/ui/haptics";
import { Button, EmptyState, ListGroup, ListRow, LoadingState, Notice, Pill, Screen, SectionHeader, cardShadow } from "../../../components/ui/primitives";
import { colors } from "../../../components/ui/theme";

type Allergy = { id: string; allergyType: string; substance: string; manifestations: string | null; discoveredAt: string | null; status: "SUSPECTED" | "CONFIRMED" | "REFUTED"; createdAt: string };
type AllergyType = "MEDICATION" | "FOOD" | "ENVIRONMENTAL" | "INTOLERANCE" | "OTHER";
const categories: { id: AllergyType; label: string }[] = [
  { id: "MEDICATION", label: "Médicament" }, { id: "FOOD", label: "Alimentaire" }, { id: "ENVIRONMENTAL", label: "Environnement" },
  { id: "INTOLERANCE", label: "Intolérance" }, { id: "OTHER", label: "Autre" },
];
const statusDisplay = { CONFIRMED: { label: "Confirmée", tone: "danger" }, REFUTED: { label: "Infirmée", tone: "neutral" }, SUSPECTED: { label: "À vérifier", tone: "accent" } } as const;
const dateLabel = (date: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(date));

export default function AllergiesScreen() {
  const [allergies, setAllergies] = useState<Allergy[]>([]);
  const [category, setCategory] = useState<AllergyType>("MEDICATION");
  const [substance, setSubstance] = useState("");
  const [manifestations, setManifestations] = useState("");
  const [discoveredAt, setDiscoveredAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const { twoColumns } = useResponsive();

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true); else setLoading(true);
    try {
      const patientId = await getMyPatientId();
      // Même lecture que l'onglet Dossier : une seule copie locale pour les deux écrans.
      const result = await cachedGet<{ allergies: Allergy[] }>(resourcePaths.medicalRecord(patientId));
      setAllergies(result.data.allergies);
      setCachedAt(result.fromCache ? result.savedAt : null);
    } catch (cause) {
      setError(cause instanceof ApiError && !isUnreachable(cause) ? cause.message : "Pas de connexion, et vos allergies n’ont pas encore été enregistrées sur ce téléphone.");
    } finally {
      setLoading(false); setRefreshing(false);
    }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function addAllergy() {
    if (!substance.trim() || saving) return;
    setSaving(true); setError(null); setSuccess(null);
    try {
      const patientId = await getMyPatientId();
      await postApi(`patients/${patientId}/allergies`, {
        allergyType: category,
        substance: substance.trim(),
        manifestations: manifestations.trim() || undefined,
        discoveredAt: discoveredAt ?? undefined,
        notes: "Déclaration saisie par le patient dans l’application mobile.",
      });
      setSubstance(""); setManifestations(""); setDiscoveredAt(null);
      haptic.success();
      setSuccess("Déclaration envoyée à votre équipe médicale pour vérification.");
      await load(true);
    } catch (cause) {
      haptic.error();
      setError(isUnreachable(cause) ? "Pas de connexion : la déclaration n’a pas été envoyée. Réessayez dès que possible." : cause instanceof Error ? cause.message : "Impossible d’enregistrer cette déclaration.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      <CachedNotice savedAt={cachedAt} />
      <Notice tone="accent" icon={{ ios: "exclamationmark.triangle.fill", android: "warning", web: "warning" }}>
        Une déclaration ne confirme pas une allergie : elle sera vérifiée par un professionnel. En cas de réaction grave, appelez les urgences.
      </Notice>

      {/* Tablette : le formulaire à gauche, les déclarations à droite. */}
      <Columns left={<>
        <SectionHeader title="Nouvelle déclaration" />
        <View className="rounded-[22px] bg-white p-4" style={[cardShadow, { borderWidth: 1, borderColor: "#f0f4f2" }]}>
          <Text className="mb-2 text-[13px] font-semibold text-[#5a7068]">Type</Text>
          <View className="flex-row flex-wrap gap-2">
            {categories.map((item) => {
              const selected = category === item.id;
              return (
                <Pressable key={item.id} accessibilityRole="radio" accessibilityState={{ selected }} onPress={() => { haptic.select(); setCategory(item.id); }}
                  className={`rounded-[14px] px-4 py-2.5 ${selected ? "bg-[#0a7a6a]" : "bg-[#eef2f0]"}`}>
                  <Text className={`text-[13px] font-semibold ${selected ? "text-white" : "text-[#13302a]"}`}>{item.label}</Text>
                </Pressable>
              );
            })}
          </View>

          <View className="mt-4 border-t border-[#e3ebe7]">
            <TextInput value={substance} onChangeText={setSubstance} placeholder="Substance concernée *" placeholderTextColor={colors.faint} accessibilityLabel="Substance concernée"
              className="min-h-[52px] border-b border-[#e3ebe7] text-[15px] text-[#13302a]" returnKeyType="next" />
            <TextInput value={manifestations} onChangeText={setManifestations} placeholder="Ce que vous avez ressenti (facultatif)" placeholderTextColor={colors.faint} accessibilityLabel="Manifestations observées"
              multiline textAlignVertical="top" className="min-h-[80px] border-b border-[#e3ebe7] py-3.5 text-[15px] text-[#13302a]" />
            <DateField label="Date de découverte" value={discoveredAt} onChange={setDiscoveredAt} />
          </View>

          {error ? <View className="mt-3"><Notice tone="danger" icon={{ ios: "xmark.octagon.fill", android: "error", web: "error" }}>{error}</Notice></View> : null}
          {success ? <View className="mt-3"><Notice tone="primary" icon={{ ios: "checkmark.circle.fill", android: "check_circle", web: "check_circle" }}>{success}</Notice></View> : null}
          <View className="mt-4">
            <Button title="Envoyer à mon médecin" icon={{ ios: "paperplane.fill", android: "send", web: "send" }} loading={saving} disabled={!substance.trim()} onPress={() => void addAllergy()} />
          </View>
        </View>

        </>} right={<>
        <SectionHeader title={`Mes déclarations (${allergies.length})`} />
        {loading ? <LoadingState label="Chargement de vos déclarations…" rows={2} />
          : allergies.length ? (
            <ListGroup>
              {allergies.map((item, index) => (
                <ListRow key={item.id} icon={{ ios: "allergens", android: "medical_services", web: "medical_services" }} tone="accent" title={item.substance} last={index === allergies.length - 1}
                  subtitle={`${categories.find((entry) => entry.id === item.allergyType)?.label ?? item.allergyType} · ${dateLabel(item.createdAt)}${item.manifestations ? `\n${item.manifestations}` : ""}`}
                  value={<Pill label={statusDisplay[item.status].label} tone={statusDisplay[item.status].tone} />} />
              ))}
            </ListGroup>
          ) : <EmptyState icon={{ ios: "checkmark.shield.fill", android: "verified_user", web: "verified_user" }} title="Aucune allergie déclarée" message={twoColumns ? "Si vous avez déjà réagi à un médicament ou un aliment, signalez-le avec le formulaire." : "Si vous avez déjà réagi à un médicament ou un aliment, signalez-le ci-dessus."} />}
      </>} />
    </Screen>
  );
}
