import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Switch,
  Text,
  View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Image } from "expo-image";
import { authClient } from "../../../lib/auth-client";
import {
  getAlarmPermission,
  requestAlarmPermission,
  type AlarmPermission,
} from "../../../lib/dose-alarms";
import { getMyPatientId } from "../../../lib/doses";
import { flushOutbox, getPendingResponses } from "../../../lib/offline-store";
import { isUnreachable } from "../../../lib/api";
import {
  exportMyData,
  fetchMyConsents,
  saveConsents,
  type ConsentState,
} from "../../../lib/privacy";
import { colors } from "../../../components/ui/theme";
import { Columns } from "../../../components/ui/responsive";
import { haptic } from "../../../components/ui/haptics";
import {
  ListGroup,
  ListRow,
  Notice,
  Screen,
  SectionHeader,
  cardShadow,
} from "../../../components/ui/primitives";
import { useCareTeam } from "../../../lib/care-team";

const initials = (name?: string | null, email?: string | null) =>
  (name?.trim() || email?.trim() || "M")
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

const shortDate = (value: string) =>
  new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(
    new Date(value),
  );
const problem = (cause: unknown, fallback: string) =>
  isUnreachable(cause)
    ? "Pas de connexion. Réessayez dès que possible."
    : cause instanceof Error
      ? cause.message
      : fallback;

const permissionLabels: Record<AlarmPermission, string> = {
  granted: "Activés",
  denied: "Bloqués",
  undetermined: "À activer",
  unsupported: "Indisponibles",
};

export default function ProfileScreen() {
  const { data: session } = authClient.useSession();
  const [imageFailed, setImageFailed] = useState(false);
  const [permission, setPermission] = useState<AlarmPermission>("granted");
  const [error, setError] = useState<string | null>(null);
  const user = session?.user;
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [consents, setConsents] = useState<ConsentState | null>(null);
  const [savingConsent, setSavingConsent] = useState(false);
  const [exporting, setExporting] = useState(false);
  const team = useCareTeam();

  useFocusEffect(
    useCallback(() => {
      void getAlarmPermission().then(setPermission);
      void fetchMyConsents()
        .then(setConsents)
        .catch(() => undefined);
    }, []),
  );

  // Consentements facultatifs (F39) : études et assistant d'IA, retirés ou redonnés à tout moment ; chaque changement est daté côté serveur.
  async function toggleConsent(kind: "research" | "aiAssist", next: boolean) {
    if (!consents) return;
    setSavingConsent(true);
    setError(null);
    try {
      const result = await saveConsents({
        version: consents.version,
        [kind]: next,
      });
      setConsents({ ...consents, ...result });
      haptic.success();
    } catch (cause) {
      haptic.error();
      setError(problem(cause, "Votre choix n’a pas été enregistré."));
    } finally {
      setSavingConsent(false);
    }
  }

  function confirmConsent(kind: "research" | "aiAssist", next: boolean) {
    if (next) {
      void toggleConsent(kind, true);
      return;
    }
    Alert.alert(
      "Retirer votre accord ?",
      kind === "research"
        ? "Vos données ne seront plus utilisées dans les études à venir. Votre suivi médical n’est pas modifié."
        : "Votre équipe soignante n’utilisera plus l’assistant d’IA pour votre dossier. Votre suivi médical n’est pas modifié.",
      [
        { text: "Annuler", style: "cancel" },
        {
          text: "Retirer",
          style: "destructive",
          onPress: () => void toggleConsent(kind, false),
        },
      ],
    );
  }

  async function onExport() {
    setExporting(true);
    setError(null);
    try {
      if (!(await exportMyData()))
        setError("L’export n’est pas disponible sur cet appareil.");
    } catch (cause) {
      haptic.error();
      setError(problem(cause, "L’export n’a pas abouti."));
    } finally {
      setExporting(false);
    }
  }

  async function onNotifications() {
    if (permission === "undetermined")
      setPermission(await requestAlarmPermission());
    else void Linking.openSettings();
  }

  async function signOut() {
    setError(null);
    try {
      const result = await authClient.signOut();
      if (result.error) {
        setError("La déconnexion n’a pas abouti. Réessayez.");
        return;
      }
      router.replace("/welcome");
    } catch {
      setError(
        "La déconnexion n’a pas abouti. Vérifiez votre connexion et réessayez.",
      );
    }
  }

  // Confirmation par une alerte système native. Les réponses hors ligne sont envoyées avant, sinon elles seraient perdues.
  async function confirmSignOut() {
    haptic.warning();
    if (getPendingResponses().length)
      await getMyPatientId()
        .then(flushOutbox)
        .catch(() => undefined);
    const unsent = getPendingResponses().length;
    const warning = unsent
      ? `\n\nAttention : ${unsent > 1 ? `${unsent} réponses n’ont` : "1 réponse n’a"} pas encore pu être envoyée${unsent > 1 ? "s" : ""} (pas de connexion). En vous déconnectant, elle${unsent > 1 ? "s seront perdues" : " sera perdue"}.`
      : "";
    Alert.alert(
      "Se déconnecter ?",
      `Les rappels de prise ne sonneront plus sur ce téléphone jusqu’à votre prochaine connexion.${warning}`,
      [
        { text: "Annuler", style: "cancel" },
        {
          text: "Se déconnecter",
          style: "destructive",
          onPress: () => void signOut(),
        },
      ],
    );
  }

  return (
    <Screen>
      {/* Tablette : identité et rappels à gauche ; données, compte et déconnexion à droite. */}
      <Columns
        alignHeaders="right"
        left={
          <>
            <View
              className="items-center rounded-[24px] bg-white px-6 py-7"
              style={[cardShadow, { borderWidth: 1, borderColor: "#f0f4f2" }]}
            >
              <View
                className="items-center justify-center overflow-hidden bg-[#0a7a6a]"
                style={{ width: 96, height: 96, borderRadius: 48 }}
              >
                {user?.image && !imageFailed ? (
                  <Image
                    source={{ uri: user.image }}
                    contentFit="cover"
                    transition={150}
                    accessibilityLabel="Photo de profil"
                    onError={() => setImageFailed(true)}
                    style={{ width: 96, height: 96 }}
                  />
                ) : (
                  <Text
                    className="font-extrabold text-white"
                    style={{ fontSize: 38, lineHeight: 42 }}
                  >
                    {initials(user?.name, user?.email)}
                  </Text>
                )}
              </View>
              <Text
                className="mt-4 text-center text-[22px] font-bold leading-[28px] text-[#13302a]"
                numberOfLines={2}
              >
                {user?.name?.trim() || "Utilisateur MedTrack"}
              </Text>
              {user?.email?.trim() ? (
                <Text
                  className="mt-1 text-center text-[14px] text-[#5a7068]"
                  numberOfLines={1}
                  ellipsizeMode="middle"
                >
                  {user.email.trim()}
                </Text>
              ) : null}
              {team?.code ? (
                <View className="mt-3 rounded-full bg-[#e2f3ec] px-3.5 py-1.5">
                  <Text
                    className="text-[12px] font-bold text-[#075a51]"
                    style={{
                      fontVariant: ["tabular-nums"],
                      letterSpacing: 0.5,
                    }}
                  >
                    Code MedTrack · {team.code}
                  </Text>
                </View>
              ) : null}
            </View>

            <SectionHeader title="Rappels" />
            <ListGroup footer="Les rappels sont programmés sur votre téléphone : ils sonnent même sans connexion internet.">
              <ListRow
                icon={{
                  ios: "bell.fill",
                  android: "notifications",
                  web: "notifications",
                }}
                tone={permission === "granted" ? "primary" : "accent"}
                title="Notifications"
                value={permissionLabels[permission]}
                chevron={permission !== "unsupported"}
                onPress={
                  permission === "unsupported"
                    ? undefined
                    : () => void onNotifications()
                }
              />
              <ListRow
                icon={{ ios: "globe", android: "public", web: "public" }}
                tone="indigo"
                title="Fuseau horaire"
                value={timeZone}
                last
              />
            </ListGroup>
          </>
        }
        right={
          <>
            <SectionHeader title="Mes données" />
            <ListGroup footer="L’export contient votre profil, vos traitements, l’historique de vos prises, vos effets indésirables déclarés et vos consentements, au format JSON.">
              <ListRow
                icon={{
                  ios: "stethoscope",
                  android: "medical_services",
                  web: "medical_services",
                }}
                title="Suivi médical"
                subtitle={
                  consents?.care?.granted
                    ? `Accepté le ${shortDate(consents.care.at)}`
                    : "Nécessaire pour utiliser MedTrack"
                }
                value={consents?.care?.granted ? "Accepté" : undefined}
              />
              <ListRow
                icon={{
                  ios: "chart.bar.doc.horizontal.fill",
                  android: "query_stats",
                  web: "query_stats",
                }}
                tone="indigo"
                title="Études anonymisées"
                subtitle={
                  consents?.research
                    ? `${consents.research.granted ? "Accordé" : "Retiré"} le ${shortDate(consents.research.at)}`
                    : "Facultatif, sans effet sur votre suivi"
                }
                value={
                  savingConsent ? (
                    <ActivityIndicator color={colors.primary} />
                  ) : (
                    <Switch
                      value={Boolean(consents?.research?.granted)}
                      disabled={!consents}
                      accessibilityLabel="Études anonymisées"
                      trackColor={{ true: colors.primary, false: "#d5ddd9" }}
                      onValueChange={(next) => {
                        haptic.select();
                        confirmConsent("research", next);
                      }}
                    />
                  )
                }
              />
              {consents?.texts.AI_ASSIST ? (
                <ListRow
                  icon={{
                    ios: "sparkles",
                    android: "auto_awesome",
                    web: "auto_awesome",
                  }}
                  tone="indigo"
                  title="Assistant d’IA de l’équipe soignante"
                  subtitle={
                    consents.aiAssist
                      ? `${consents.aiAssist.granted ? "Accordé" : "Retiré"} le ${shortDate(consents.aiAssist.at)}`
                      : "Facultatif, installé sur les serveurs de MedTrack"
                  }
                  value={
                    savingConsent ? (
                      <ActivityIndicator color={colors.primary} />
                    ) : (
                      <Switch
                        value={Boolean(consents.aiAssist?.granted)}
                        accessibilityLabel="Assistant d’IA de l’équipe soignante"
                        trackColor={{ true: colors.primary, false: "#d5ddd9" }}
                        onValueChange={(next) => {
                          haptic.select();
                          confirmConsent("aiAssist", next);
                        }}
                      />
                    )
                  }
                />
              ) : null}
              <ListRow
                icon={{
                  ios: "square.and.arrow.up",
                  android: "ios_share",
                  web: "ios_share",
                }}
                tone="accent"
                title="Exporter mes données"
                value={
                  exporting ? (
                    <ActivityIndicator color={colors.primary} />
                  ) : undefined
                }
                chevron={!exporting}
                last
                onPress={exporting ? undefined : () => void onExport()}
              />
            </ListGroup>

            <SectionHeader title="Compte" />
            <ListGroup>
              <ListRow
                icon={{ ios: "person.fill", android: "person", web: "person" }}
                title="Nom"
                value={user?.name?.trim() || "Non renseigné"}
              />
              <ListRow
                icon={{ ios: "envelope.fill", android: "mail", web: "mail" }}
                tone="indigo"
                title="E-mail"
                value={user?.email?.trim() || "Non renseigné"}
                last={!team}
              />
              {team ? (
                <ListRow
                  icon={{
                    ios: "person.text.rectangle",
                    android: "badge",
                    web: "badge",
                  }}
                  title="Code MedTrack"
                  value={team.code}
                  last
                />
              ) : null}
            </ListGroup>

            <View className="mt-6">
              <ListGroup>
                <ListRow
                  icon={{
                    ios: "rectangle.portrait.and.arrow.right",
                    android: "logout",
                    web: "logout",
                  }}
                  title="Se déconnecter"
                  destructive
                  onPress={() => void confirmSignOut()}
                />
                <ListRow
                  icon={{ ios: "trash.fill", android: "delete", web: "delete" }}
                  title="Supprimer mon compte"
                  destructive
                  chevron
                  last
                  onPress={() => router.push("/delete-account")}
                />
              </ListGroup>
            </View>
            {error ? (
              <View className="mt-3">
                <Notice
                  tone="danger"
                  icon={{
                    ios: "xmark.octagon.fill",
                    android: "error",
                    web: "error",
                  }}
                >
                  {error}
                </Notice>
              </View>
            ) : null}
          </>
        }
      />

      <Text className="mt-8 text-center text-[13px] text-[#5a7068]">
        Vos données de santé sont protégées et confidentielles.
      </Text>
    </Screen>
  );
}
