import { useCallback, useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { ConsentChoices } from "../components/consent-choices";
import { haptic } from "../components/ui/haptics";
import { Button, ErrorState, LoadingState, Notice } from "../components/ui/primitives";
import { ApiError, isUnreachable } from "../lib/api";
import { fetchMyConsents, saveConsents, type ConsentState } from "../lib/privacy";

/**
 * Consentement requis (F39) : compte créé avant la v1.1, ou texte mis à jour depuis le dernier accord.
 * L'application reste sur cet écran tant que le suivi médical n'est pas accepté.
 */
export default function ConsentScreen() {
  const [state, setState] = useState<ConsentState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [care, setCare] = useState(false);
  const [research, setResearch] = useState(false);
  const [aiAssist, setAiAssist] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => fetchMyConsents().then((data) => {
    setLoadError(null);
    setState(data);
    setResearch(Boolean(data.research?.granted));
    setAiAssist(Boolean(data.aiAssist?.granted));
  }).catch((cause: unknown) => setLoadError(isUnreachable(cause) ? "Pas de connexion. Réessayez dès que possible." : cause instanceof Error ? cause.message : "Chargement impossible.")), []);

  useEffect(() => { void load(); }, [load]);

  async function submit() {
    if (!state) return;
    setSaving(true); setError(null);
    try {
      await saveConsents({ version: state.version, care: true, research, ...(state.texts.AI_ASSIST ? { aiAssist } : {}) });
      haptic.success();
      router.replace("/(tabs)/(accueil)");
    } catch (cause) {
      haptic.error();
      if (cause instanceof ApiError && cause.code === "CONSENT_VERSION_OUTDATED") { setError(cause.message); void load(); return; }
      setError(isUnreachable(cause) ? "Pas de connexion : vos choix n’ont pas été enregistrés." : cause instanceof Error ? cause.message : "Enregistrement impossible.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <SafeAreaView className="flex-1 bg-[#f4f8f6]">
      <ScrollView contentContainerClassName="px-5 pb-10 pt-6">
        <View className="mx-auto w-full max-w-[560px]">
          <Text className="text-[13px] font-semibold uppercase tracking-[0.6px] text-[#5b6e67]">Vos données</Text>
          <Text className="mt-1 text-[30px] font-extrabold leading-9 tracking-[-0.6px] text-[#18352f]">Votre consentement</Text>
          <Text className="mt-2 text-[14px] leading-5 text-[#71827c]">Des accords distincts : le premier est nécessaire pour utiliser MedTrack, les suivants sont libres.</Text>

          {!state && !loadError ? <LoadingState label="Chargement du texte de consentement…" rows={2} /> : null}
          {loadError ? <ErrorState message={loadError} onRetry={() => void load()} /> : null}
          {state ? <>
            {state.outdated ? <View className="mt-5"><Notice tone="accent" icon={{ ios: "doc.text.fill", android: "description", web: "description" }}>Le texte a été mis à jour depuis votre dernier accord. Relisez-le puis confirmez.</Notice></View> : null}
            <View className="mt-5">
              <ConsentChoices texts={state.texts} care={care} research={research} aiAssist={aiAssist} onCareChange={setCare} onResearchChange={setResearch} onAiAssistChange={setAiAssist} />
            </View>
            {error ? <View className="mt-4"><Notice tone="danger" icon={{ ios: "exclamationmark.circle.fill", android: "error", web: "error" }}>{error}</Notice></View> : null}
            <View className="mt-5">
              <Button title="Confirmer mes choix" loading={saving} disabled={!care} onPress={() => void submit()} />
            </View>
            {!care ? <Text className="mt-3 text-center text-[12px] text-[#5b6e67]">Activez « {state.texts.CARE.title} » pour continuer.</Text> : null}
          </> : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
