import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { ApiError, postApi } from "../lib/api";
import { resetPatientCache } from "../lib/doses";
import { fetchConsentTexts, type ConsentTexts } from "../lib/privacy";
import { ConsentChoices } from "../components/consent-choices";

const situations = ["Célibataire", "Marié(e)", "Divorcé(e)", "Veuf(ve)"] as const;
const genders = ["Masculin", "Féminin"] as const;

type PatientProfile = {
  dateOfBirth: string;
  placeOfBirth: string;
  residence: string;
  phone: string;
  situation: string;
  profession: string;
  gender: string;
};

function ProfileField({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType = "default",
  autoCapitalize = "words",
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  keyboardType?: "default" | "phone-pad";
  autoCapitalize?: "none" | "words";
}) {
  return (
    <View className="gap-2">
      <Text className="text-xs font-semibold text-[#53665f]">{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#9aa8a2"
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize}
        autoCorrect={false}
        className="h-[54px] rounded-[14px] border border-[#dfe9e4] bg-white px-4 text-[15px] text-[#18352f]"
      />
    </View>
  );
}

export default function PatientProfileScreen() {
  const [profile, setProfile] = useState<PatientProfile>({
    dateOfBirth: "",
    placeOfBirth: "",
    residence: "",
    phone: "",
    situation: "",
    profession: "",
    gender: "",
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Consentement (F39) : le texte vient du serveur pour que la version enregistrée soit celle affichée.
  const [consentTexts, setConsentTexts] = useState<ConsentTexts | null>(null);
  const [care, setCare] = useState(false);
  const [research, setResearch] = useState(false);
  const [aiAssist, setAiAssist] = useState(false);

  useEffect(() => {
    // Hors ligne : le consentement sera demandé à l'écran suivant, une fois la connexion revenue.
    void fetchConsentTexts().then(setConsentTexts).catch(() => undefined);
  }, []);

  function update<K extends keyof PatientProfile>(key: K, value: PatientProfile[K]) {
    setProfile((current) => ({ ...current, [key]: value }));
    setError(null);
  }

  async function submitProfile() {
    const normalized = {
      ...profile,
      placeOfBirth: profile.placeOfBirth.trim(),
      residence: profile.residence.trim(),
      phone: profile.phone.trim(),
      profession: profile.profession.trim(),
    };
    if (Object.values(normalized).some((value) => !value)) {
      setError("Renseignez tous les champs pour continuer.");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized.dateOfBirth)) {
      setError("La date doit être au format AAAA-MM-JJ, par exemple 1990-04-23.");
      return;
    }

    if (consentTexts && !care) {
      setError(`Acceptez « ${consentTexts.texts.CARE.title} » pour créer votre dossier.`);
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      await postApi<{ message?: string }>("patients", {
        ...normalized,
        ...(consentTexts ? { consents: { version: consentTexts.version, care: true, research, ...(consentTexts.texts.AI_ASSIST ? { aiAssist } : {}) } } : {}),
      });
      router.replace("/(tabs)/(accueil)");
    } catch (submitError) {
      // Le profil existe déjà (écran affiché à tort, double appui) : on continue vers l'accueil.
      if (submitError instanceof ApiError && submitError.code === "PATIENT_PROFILE_EXISTS") {
        resetPatientCache();
        router.replace("/(tabs)/(accueil)");
        return;
      }
      setError(submitError instanceof Error ? submitError.message : "Impossible d’enregistrer le profil. Réessayez.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <SafeAreaView className="flex-1 bg-[#f4f8f6]">
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          className="flex-1"
          contentContainerClassName="grow px-5 pb-8 pt-5"
          keyboardShouldPersistTaps="handled"
        >
          <View className="mx-auto w-full max-w-[520px]">
            <View className="mb-6 h-14 w-14 items-center justify-center rounded-[20px] bg-[#dff2e9]">
              <Text className="text-[22px] font-bold text-[#087c6b]">1</Text>
            </View>
            <Text className="text-[30px] font-extrabold leading-9 tracking-[-0.6px] text-[#18352f]">
              Complétez votre profil patient
            </Text>
            <Text className="mt-2 text-sm leading-5 text-[#71827c]">
              Ces informations créent votre dossier patient. Vous pourrez ensuite saisir le code remis par votre médecin.
            </Text>

            <View className="mt-7 gap-4">
              <ProfileField
                label="Date de naissance"
                value={profile.dateOfBirth}
                onChangeText={(value) => update("dateOfBirth", value)}
                placeholder="AAAA-MM-JJ"
                autoCapitalize="none"
              />
              <ProfileField
                label="Lieu de naissance"
                value={profile.placeOfBirth}
                onChangeText={(value) => update("placeOfBirth", value)}
                placeholder="Ville ou localité"
              />
              <ProfileField
                label="Lieu de résidence"
                value={profile.residence}
                onChangeText={(value) => update("residence", value)}
                placeholder="Ville, quartier, adresse"
              />
              <ProfileField
                label="Téléphone"
                value={profile.phone}
                onChangeText={(value) => update("phone", value)}
                placeholder="Votre numéro de téléphone"
                keyboardType="phone-pad"
                autoCapitalize="none"
              />
              <ProfileField
                label="Profession"
                value={profile.profession}
                onChangeText={(value) => update("profession", value)}
                placeholder="Votre profession"
              />

              <View className="gap-2">
                <Text className="text-xs font-semibold text-[#53665f]">Situation familiale</Text>
                <View className="flex-row flex-wrap gap-2">
                  {situations.map((situation) => {
                    const selected = profile.situation === situation;
                    return (
                      <Pressable
                        key={situation}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => update("situation", situation)}
                        className={`rounded-[14px] border px-3 py-3 ${selected ? "border-[#087c6b] bg-[#e5f4ed]" : "border-[#dfe9e4] bg-white"}`}
                      >
                        <Text className={`text-xs font-semibold ${selected ? "text-[#087c6b]" : "text-[#53665f]"}`}>{situation}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View className="gap-2">
                <Text className="text-xs font-semibold text-[#53665f]">Genre</Text>
                <View className="flex-row gap-2">
                  {genders.map((gender) => {
                    const selected = profile.gender === gender;
                    return (
                      <Pressable
                        key={gender}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => update("gender", gender)}
                        className={`flex-1 items-center rounded-[14px] border px-4 py-3.5 ${selected ? "border-[#087c6b] bg-[#e5f4ed]" : "border-[#dfe9e4] bg-white"}`}
                      >
                        <Text className={`text-sm font-semibold ${selected ? "text-[#087c6b]" : "text-[#53665f]"}`}>{gender}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </View>

            {consentTexts ? (
              <View className="mt-7 gap-2">
                <Text className="text-xs font-semibold text-[#53665f]">Utilisation de vos données</Text>
                <ConsentChoices texts={consentTexts.texts} care={care} research={research} aiAssist={aiAssist}
                  onCareChange={(value) => { setCare(value); setError(null); }} onResearchChange={setResearch} onAiAssistChange={setAiAssist} />
              </View>
            ) : null}

            {error && <Text accessibilityRole="alert" className="mt-4 text-sm leading-5 text-red-600">{error}</Text>}

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: isSubmitting }}
              disabled={isSubmitting}
              onPress={() => void submitProfile()}
              className={`mt-6 min-h-[56px] flex-row items-center justify-center gap-2 rounded-[18px] ${isSubmitting ? "bg-[#9dbab1]" : "bg-[#087c6b] active:bg-[#075a51]"}`}
            >
              {isSubmitting ? <ActivityIndicator color="white" /> : <Text className="text-sm font-extrabold text-white">Enregistrer et continuer</Text>}
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
