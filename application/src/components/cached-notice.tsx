import { View } from "react-native";
import { Notice } from "./ui/primitives";

const savedLabel = (iso: string) => {
  const date = new Date(iso);
  const sameDay = date.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat("fr-FR", sameDay ? { timeStyle: "short" } : { dateStyle: "short", timeStyle: "short" }).format(date);
};

/** Écran affiché depuis la copie enregistrée sur le téléphone (pas de connexion). */
export function CachedNotice({ savedAt }: { savedAt: string | null }) {
  if (!savedAt) return null;
  return (
    <View className="mb-4">
      <Notice tone="neutral" icon={{ ios: "wifi.slash", android: "wifi_off", web: "wifi_off" }} title="Hors connexion">
        {`Informations enregistrées sur votre téléphone ${new Date(savedAt).toDateString() === new Date().toDateString() ? "à" : "le"} ${savedLabel(savedAt)}. Tirez vers le bas pour actualiser dès que vous êtes connecté.`}
      </Notice>
    </View>
  );
}
