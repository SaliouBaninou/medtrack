import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, Text, TextInput, View } from "react-native";
import { SymbolView } from "expo-symbols";
import { getApi, postApi } from "../lib/api";
import { haptic } from "./ui/haptics";

type AcceptInvitationResponse = {
  success: boolean;
  message: string;
};

type PatientResponse = {
  patient: { doctorId: string | null };
};

export function DoctorInvitationCard() {
  const [code, setCode] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  // null tant que l'on ne sait pas : évite d'afficher le formulaire un instant à un patient déjà associé.
  const [isAssociated, setIsAssociated] = useState<boolean | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  useEffect(() => {
    let isCurrent = true;
    void getApi<PatientResponse>("patients/me")
      .then((result) => {
        if (isCurrent) setIsAssociated(Boolean(result.patient?.doctorId));
      })
      .catch(() => {
        // A missing patient profile or a temporary network error should not
        // prevent the patient from entering an invitation code.
        if (isCurrent) setIsAssociated(false);
      });
    return () => {
      isCurrent = false;
    };
  }, []);

  async function submitCode() {
    const invitationCode = code.trim().toUpperCase();
    if (invitationCode.length < 8 || invitationCode.length > 32) {
      setFeedback({ type: "error", message: "Le code doit contenir entre 8 et 32 caractères." });
      return;
    }

    setIsSubmitting(true);
    setFeedback(null);
    try {
      const result = await postApi<AcceptInvitationResponse>("patients/invitations/accept", {
        code: invitationCode,
      });
      setCode("");
      setIsAssociated(true);
      // Confirmation ponctuelle par une alerte système ; aucune carte ne reste ensuite sur l'accueil.
      haptic.success();
      Alert.alert("Médecin associé", result.message || "Votre compte est associé à votre médecin.");
    } catch (error) {
      setFeedback({
        type: "error",
        message: error instanceof Error
          ? error.message
          : "Impossible de valider le code. Vérifiez votre connexion et réessayez.",
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  // Déjà associé (ou statut encore inconnu) : rien à afficher sur l'accueil.
  if (isAssociated !== false) return null;

  return (
    <View className="mt-5 rounded-[28px] border border-[#dcebe4] bg-white p-5">
      <View className="mb-4 flex-row items-center gap-3">
        <View className="h-12 w-12 items-center justify-center rounded-[18px] bg-[#e7f5ef]">
          <SymbolView name={{ ios: "person.badge.plus", android: "person_add", web: "person_add" }} size={21} tintColor="#087c6b" />
        </View>
        <View className="flex-1">
          <Text className="text-base font-extrabold text-[#18352f]">Associer mon médecin</Text>
          <Text className="mt-1 text-xs leading-[18px] text-[#5b6e67]">Saisissez le code d’invitation remis par votre médecin.</Text>
        </View>
      </View>

      <TextInput
        accessibilityLabel="Code d’invitation du médecin"
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={32}
        onChangeText={(value) => {
          setCode(value.toUpperCase());
          setFeedback(null);
        }}
        onSubmitEditing={() => void submitCode()}
        placeholder="Ex. A1B2C3D4E5F6"
        placeholderTextColor="#9aa8a2"
        returnKeyType="done"
        value={code}
        className="h-[56px] rounded-[18px] border border-[#e3ece8] bg-[#f8fbf9] px-4 text-base font-bold tracking-[1.5px] text-[#18352f]"
      />

      {feedback && (
        <Text className={`mt-3 text-xs leading-[18px] ${feedback.type === "success" ? "text-[#087c6b]" : "text-[#b7463d]"}`}>
          {feedback.message}
        </Text>
      )}

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: isSubmitting }}
        disabled={isSubmitting || code.trim().length < 8}
        onPress={() => void submitCode()}
        className={`mt-3 min-h-[54px] flex-row items-center justify-center gap-2 rounded-[18px] ${isSubmitting || code.trim().length < 8 ? "bg-[#9dbab1]" : "bg-[#087c6b] active:bg-[#075a51]"}`}
      >
        {isSubmitting ? (
          <ActivityIndicator color="white" />
        ) : (
          <>
            <Text className="text-sm font-extrabold text-white">Valider le code</Text>
            <SymbolView name={{ ios: "arrow.right", android: "arrow_forward", web: "arrow_forward" }} size={17} tintColor="white" />
          </>
        )}
      </Pressable>
      <Text className="mt-3 text-center text-[12px] leading-[17px] text-[#5b6e67]">Le code est personnel, valable 7 jours et utilisable une seule fois.</Text>
    </View>
  );
}
