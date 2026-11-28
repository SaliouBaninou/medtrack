import { Text, View } from "react-native";
import { dismissRejections, useOfflineState } from "../lib/offline-store";
import { Button, Notice } from "./ui/primitives";

const timeLabel = (iso: string) => {
  const date = new Date(iso);
  const sameDay = date.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat("fr-FR", sameDay ? { timeStyle: "short" } : { dateStyle: "short", timeStyle: "short" }).format(date);
};

/** État de la synchronisation : hors connexion, réponses en attente d'envoi, réponses refusées par le serveur. */
export function SyncBanner({ fromCache }: { fromCache?: boolean }) {
  const { pending, offline, syncedAt, rejected } = useOfflineState();
  const isOffline = Boolean(fromCache || offline);
  if (!isOffline && pending === 0 && rejected.length === 0) return null;

  return (
    <View className="mb-4 gap-3">
      {rejected.length > 0 && (
        <Notice tone="danger" icon={{ ios: "exclamationmark.triangle.fill", android: "sync_problem", web: "sync_problem" }}
          title={rejected.length > 1 ? `${rejected.length} réponses non prises en compte` : "Une réponse non prise en compte"}
          action={<Button title="J’ai compris" variant="secondary" compact onPress={dismissRejections} />}>
          {[...new Set(rejected.map((item) => item.message))].join("\n")}
        </Notice>
      )}
      {isOffline ? (
        <Notice tone="neutral" icon={{ ios: "wifi.slash", android: "wifi_off", web: "wifi_off" }} title="Hors connexion">
          {syncedAt ? `Planning enregistré à ${timeLabel(syncedAt)}. ` : ""}Vos rappels sonnent quand même et vos réponses sont gardées sur le téléphone{pending ? ` (${pending} à envoyer)` : ""}.
        </Notice>
      ) : pending > 0 ? (
        <Notice tone="indigo" icon={{ ios: "arrow.triangle.2.circlepath", android: "sync", web: "sync" }}>
          <Text>{pending > 1 ? `${pending} réponses en cours d’envoi…` : "1 réponse en cours d’envoi…"}</Text>
        </Notice>
      ) : null}
    </View>
  );
}
