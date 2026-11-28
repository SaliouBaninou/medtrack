import { useState } from "react";
import { Alert, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { haptic } from "../components/ui/haptics";
import { Button, Icon, ListGroup, ListRow, Notice } from "../components/ui/primitives";
import { colors } from "../components/ui/theme";
import { isUnreachable } from "../lib/api";
import { authClient } from "../lib/auth-client";
import { cancelAllDoseAlarms } from "../lib/dose-alarms";
import { cancelAppointmentReminders } from "../lib/appointments";
import { resetPatientCache } from "../lib/doses";
import { clearOfflineData, getPendingResponses, setOfflineOwner } from "../lib/offline-store";
import { DELETION_CONFIRMATION, deleteMyAccount } from "../lib/privacy";

/**
 * Suppression du compte par le patient, en feuille native. Irréversible : le patient lit ce qui est effacé et ce qui
 * est conservé, puis saisit SUPPRIMER. Après suppression, les rappels et les données du téléphone sont effacés.
 */
export default function DeleteAccountScreen() {
  const { data: session } = authClient.useSession();
  const [confirmation, setConfirmation] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unsent = getPendingResponses().length;
  const ready = confirmation.trim().toUpperCase() === DELETION_CONFIRMATION;

  async function remove() {
    setDeleting(true); setError(null);
    try {
      await deleteMyAccount(confirmation);
      haptic.success();
      // Le serveur a fermé les sessions : on nettoie le téléphone sans attendre la déconnexion locale.
      const userId = session?.user.id;
      await cancelAllDoseAlarms().catch(() => undefined);
      await cancelAppointmentReminders().catch(() => undefined);
      resetPatientCache();
      await setOfflineOwner(null).catch(() => undefined);
      if (userId) await clearOfflineData(userId).catch(() => undefined);
      await authClient.signOut().catch(() => undefined);
      router.dismissAll();
      router.replace("/welcome");
      Alert.alert("Compte supprimé", "Vos rappels sont arrêtés et vous êtes déconnecté. Vous pouvez recréer un compte à tout moment avec la même adresse e-mail.");
    } catch (cause) {
      haptic.error();
      setError(isUnreachable(cause) ? "Pas de connexion : votre compte n’a pas été supprimé. Réessayez dès que possible." : cause instanceof Error ? cause.message : "La suppression n’a pas abouti.");
    } finally {
      setDeleting(false);
    }
  }

  function confirmRemove() {
    haptic.warning();
    Alert.alert("Supprimer définitivement ?", "Cette action ne peut pas être annulée.", [
      { text: "Annuler", style: "cancel" },
      { text: "Supprimer mon compte", style: "destructive", onPress: () => void remove() },
    ]);
  }

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} keyboardShouldPersistTaps="handled" contentContainerClassName="px-4 pb-10 pt-7">
      <View className="mx-auto w-full max-w-[560px]">
        <View className="flex-row items-start justify-between gap-3">
          <View className="flex-1">
            <Text className="text-[13px] font-semibold uppercase tracking-[0.6px] text-[#5a7068]">Mes données</Text>
            <Text className="mt-1 text-[26px] font-bold leading-[32px] text-[#13302a]">Supprimer mon compte</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Fermer" hitSlop={12} onPress={() => router.back()} className="h-10 w-10 items-center justify-center rounded-[14px] bg-[#edf2ef]">
            <Icon name={{ ios: "xmark", android: "close", web: "close" }} size={14} color={colors.muted} />
          </Pressable>
        </View>

        <Text className="mb-2 mt-5 text-[13px] font-semibold text-[#5b6e67]">Ce qui est effacé</Text>
        <ListGroup>
          <ListRow icon={{ ios: "person.crop.circle.badge.xmark", android: "person_off", web: "person_off" }} tone="danger" title="Votre identité"
            subtitle="Nom, e-mail, photo, téléphone, adresse, lieu de naissance, profession, situation familiale." />
          <ListRow icon={{ ios: "bell.slash.fill", android: "notifications_off", web: "notifications_off" }} tone="danger" title="Vos rappels et traitements en cours"
            subtitle="Les ordonnances sont arrêtées et plus aucune alarme ne sonnera." />
          <ListRow icon={{ ios: "key.fill", android: "key", web: "key" }} tone="danger" title="Votre accès" subtitle="Mot de passe et connexions sur tous vos appareils." last />
        </ListGroup>

        <Text className="mb-2 mt-5 text-[13px] font-semibold text-[#5b6e67]">Ce qui est conservé, sans votre identité</Text>
        <ListGroup footer="Votre établissement de santé doit conserver le dossier médical. Si vous aviez accepté les études, vos données anonymes peuvent y servir.">
          <ListRow icon={{ ios: "folder.fill", android: "folder", web: "folder" }} tone="indigo" title="Votre dossier médical"
            subtitle="Traitements, historique des prises, effets indésirables déclarés, sexe et année de naissance." last />
        </ListGroup>

        {unsent ? <View className="mt-4"><Notice tone="accent" icon={{ ios: "icloud.slash.fill", android: "cloud_off", web: "cloud_off" }}>{unsent > 1 ? `${unsent} réponses n’ont` : "1 réponse n’a"} pas encore été envoyée{unsent > 1 ? "s" : ""} et sera perdue.</Notice></View> : null}

        <View className="mt-5 rounded-[24px] bg-white p-5">
          <Text className="text-[14px] text-[#13302a]">Pour confirmer, saisissez <Text className="font-bold">{DELETION_CONFIRMATION}</Text></Text>
          <TextInput value={confirmation} onChangeText={(value) => { setConfirmation(value); setError(null); }} autoCapitalize="characters" autoCorrect={false}
            placeholder={DELETION_CONFIRMATION} placeholderTextColor={colors.faint} accessibilityLabel="Confirmation"
            className="mt-3 h-[50px] rounded-[14px] bg-[#f2f6f4] px-3.5 text-[16px] font-semibold tracking-[1px] text-[#13302a]" />
          {error ? <View className="mt-3"><Notice tone="danger" icon={{ ios: "exclamationmark.circle.fill", android: "error", web: "error" }}>{error}</Notice></View> : null}
          <View className="mt-4">
            <Button title="Supprimer mon compte" variant="destructive" icon={{ ios: "trash.fill", android: "delete", web: "delete" }}
              loading={deleting} disabled={!ready} onPress={confirmRemove} />
          </View>
        </View>
      </View>
    </ScrollView>
  );
}
