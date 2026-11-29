import { useCallback, useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { authClient } from "../../../lib/auth-client";
import { getAlarmPermission, requestAlarmPermission, rescheduleDoseAlarms, type AlarmPermission } from "../../../lib/dose-alarms";
import { groupBySlot, isAnswerable, type DoseSlot } from "../../../lib/doses";
import { treatmentLines, useHomeInsights } from "../../../lib/home-insights";
import { DoctorNotesSection, OtherIntakesCard, TreatmentsSection, WeekCard } from "../../../components/home-insights";
import { dayLabel, relativeTime, todayIn, useNow, usePlanning } from "../../../lib/use-planning";
import { DoctorInvitationCard } from "../../../components/doctor-invitation-card";
import { AppointmentsCard } from "../../../components/appointments-card";
import { SyncBanner } from "../../../components/sync-banner";
import { haptic } from "../../../components/ui/haptics";
import { Button, Card, Icon, IconTile, Notice, Screen, SectionHeader, cardShadow, isAndroid } from "../../../components/ui/primitives";
import { ProgressRing } from "../../../components/ui/progress-ring";
import { colors, tones, type Tone } from "../../../components/ui/theme";
import { Columns, useResponsive } from "../../../components/ui/responsive";

export default function HomeScreen() {
  const { data: session } = authClient.useSession();
  const { planning, refreshing, reload } = usePlanning();
  const now = useNow();
  const firstName = session?.user.name?.trim().split(/\s+/)[0] || "";
  const [permission, setPermission] = useState<AlarmPermission>("granted");
  // Semaine, traitements et retours du médecin (serveur) ; chaque bloc est masqué hors connexion.
  const insights = useHomeInsights();
  const insets = useSafeAreaInsets();
  const { gutter } = useResponsive();
  useFocusEffect(useCallback(() => { void getAlarmPermission().then(setPermission); }, []));

  async function enableAlarms() {
    const result = await requestAlarmPermission();
    setPermission(result);
    if (result === "granted") { haptic.success(); if (planning) await rescheduleDoseAlarms(planning.doses); }
  }

  const doses = planning?.doses ?? [];
  const today = planning ? todayIn(planning.timeZone) : "";
  const todayDoses = doses.filter((dose) => dose.localDate === today);
  const answered = todayDoses.filter((dose) => dose.status !== "PENDING").length;
  const taken = todayDoses.filter((dose) => dose.status === "TAKEN" || dose.status === "TAKEN_LATE").length;
  const toAnswer = doses.filter((dose) => isAnswerable(dose, now));
  const next = groupBySlot(doses.filter((dose) => dose.status === "PENDING")).find((slot) => slot.doses.some((dose) => isAnswerable(dose, now)) || new Date(slot.scheduledAt).getTime() > now);
  const nextIsNow = Boolean(next?.doses.some((dose) => isAnswerable(dose, now)));
  const todaySlots = groupBySlot(todayDoses);
  const overdue = groupBySlot(doses.filter((dose) => dose.localDate < today && isAnswerable(dose, now)));

  const greetingRow = (
    <View className="flex-row items-center justify-between gap-3 px-1">
      <View className="min-w-0 flex-1">
        <Text className="text-[13px] font-medium text-[#5a7068]">Bonjour,</Text>
        <Text className="text-[24px] font-extrabold leading-[30px] tracking-[-0.5px] text-[#13302a]" numberOfLines={1}>
          {firstName || "Bienvenue"}
        </Text>
      </View>
      {planning ? (
        <View
          className="shrink-0 flex-row items-center gap-2 rounded-[16px] bg-white px-3.5 py-2.5"
          style={[cardShadow, { borderWidth: 1, borderColor: "#f0f4f2" }]}
        >
          <Icon name={{ ios: "calendar", android: "calendar_today", web: "calendar_today" }} size={15} color={colors.primary} />
          <Text className="text-[13px] font-semibold capitalize text-[#13302a]">{dayLabel(today)}</Text>
        </View>
      ) : null}
    </View>
  );

  return (
    <Screen hideTitle refreshing={refreshing} onRefresh={() => void reload("refresh")}>
      {/* Android : salutation sur un bandeau vert en dégradé, en haut de l'écran. iPhone : salutation simple. */}
      {isAndroid ? (
        <LinearGradient colors={["#cfeadf", colors.background]} style={{ marginHorizontal: -gutter, marginTop: -(insets.top + 8), paddingTop: insets.top + 22, paddingHorizontal: gutter, paddingBottom: 14 }}>
          {greetingRow}
        </LinearGradient>
      ) : null}
      <SyncBanner fromCache={planning?.source === "cache"} />
      {isAndroid ? null : greetingRow}

      {/* Tablette : prochaine prise, journée et semaine à gauche ; rappels, traitements et retours du médecin à droite. */}
      <View className="mt-4">
        <Columns alignHeaders="right" left={<>
        <View className="overflow-hidden rounded-[28px] bg-[#075a51] p-6" style={cardShadow}>
          <View className="absolute -right-12 -top-14 h-48 w-48 rounded-full bg-white/5" />
          <View className="absolute -right-2 top-10 h-[106px] w-[106px] rounded-full bg-white/5" />
          <View className="absolute -left-16 bottom-6 h-32 w-32 rounded-full bg-white/5" />
          <View className="flex-row items-center gap-2">
            <Icon name={{ ios: nextIsNow ? "bell.badge.fill" : "clock.fill", android: nextIsNow ? "notifications_active" : "schedule", web: "schedule" }} size={15} color="#a8e3cf" />
            <Text className="text-[11px] font-semibold uppercase tracking-[1.5px] text-[#a8e3cf]">{nextIsNow ? "C’est l’heure" : "Prochaine prise"}</Text>
          </View>
          {next ? (
            <>
              <Text className="mt-2 text-[44px] font-bold tracking-[-1px] text-white" style={{ fontVariant: ["tabular-nums"] }}>{next.localTime}</Text>
              <Text className="text-[14px] text-[#cfe9df]">{next.localDate === today ? relativeTime(next.scheduledAt, now) : <Text className="capitalize">{dayLabel(next.localDate, { weekday: "long", day: "numeric", month: "short" })}</Text>} · {next.doses.map((dose) => dose.medication.brandName).join(", ")}</Text>
              {nextIsNow ? (
                <View className="mt-4">
                  <Button title="Répondre maintenant" variant="secondary" icon={{ ios: "checkmark.circle", android: "check_circle", web: "check_circle" }}
                    onPress={() => router.push({ pathname: "/dose-response", params: { slot: next.scheduledAt, action: "open" } })} />
                </View>
              ) : permission === "granted" ? (
                <View className="mt-3 flex-row items-center gap-1.5">
                  <Icon name={{ ios: "bell.fill", android: "notifications", web: "notifications" }} size={12} color="#a8e3cf" />
                  <Text className="text-[12px] text-[#a8e3cf]">Rappel programmé sur ce téléphone</Text>
                </View>
              ) : null}
            </>
          ) : (
            <Text className="mt-2 text-[17px] font-semibold leading-6 text-white">{planning ? "Aucune prise prévue pour le moment." : "Chargement de votre traitement…"}</Text>
          )}
        </View>

        {todayDoses.length > 0 && (
          <Card className="mt-4">
            <View className="flex-row items-center gap-4">
              <ProgressRing value={todayDoses.length ? answered / todayDoses.length : 0} color={colors.primary} track={colors.primarySoft}>
                <Text className="text-[16px] font-bold text-[#13302a]">{answered}/{todayDoses.length}</Text>
              </ProgressRing>
              <View className="flex-1">
                <Text className="text-[16px] font-bold text-[#13302a]">Aujourd’hui</Text>
                <Text className="mt-1 text-[13px] leading-[18px] text-[#5b6e67]">{taken} prise{taken > 1 ? "s" : ""} effectuée{taken > 1 ? "s" : ""}{toAnswer.length ? ` · ${toAnswer.length} à renseigner` : ""}</Text>
              </View>
            </View>
            {isAndroid ? (
              <View className="mt-4 h-2 flex-row overflow-hidden rounded-full bg-[#e2f3ec]" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <View style={{ width: `${(taken / todayDoses.length) * 100}%` }} className="h-full bg-[#0a7a6a]" />
                <View style={{ width: `${((answered - taken) / todayDoses.length) * 100}%` }} className="h-full bg-[#e5a54b]" />
              </View>
            ) : null}
          </Card>
        )}

        {planning ? <WeekCard daily={insights.daily} weekRate={insights.weekRate} today={today} /> : null}

        {permission === "undetermined" || permission === "denied" ? (
          <View className="mt-4">
            <Notice tone="accent" icon={{ ios: "bell.slash.fill", android: "notifications_off", web: "notifications_off" }} title="Rappels désactivés"
              action={permission === "undetermined"
                ? <Button title="Activer les rappels" compact onPress={() => void enableAlarms()} />
                : <Button title="Ouvrir les réglages" variant="secondary" compact onPress={() => void Linking.openSettings()} />}>
              Sans notifications, vous ne serez pas prévenu à l’heure de vos prises.
            </Notice>
          </View>
        ) : null}

        </>} right={<>
        {overdue.length > 0 && <>
          <SectionHeader title="Sans réponse" />
          <View className="overflow-hidden rounded-[22px] bg-white" style={cardShadow}>
            {overdue.map((slot, index) => <ReminderRow key={slot.scheduledAt} slot={slot} now={now} last={index === overdue.length - 1} dateLabel={dayLabel(slot.localDate, { weekday: "short", day: "numeric" })} />)}
          </View>
        </>}

        {todaySlots.length > 0 && <>
          <SectionHeader title="Rappels d’aujourd’hui" />
          <View className="overflow-hidden rounded-[22px] bg-white" style={cardShadow}>
            {todaySlots.map((slot, index) => <ReminderRow key={slot.scheduledAt} slot={slot} now={now} last={index === todaySlots.length - 1} />)}
          </View>
        </>}

        {planning ? <AppointmentsCard compact /> : null}
        {planning ? <TreatmentsSection lines={treatmentLines(doses, insights.prescriptions, today)} today={today} /> : null}
        {planning ? <OtherIntakesCard intakes={insights.otherIntakes} /> : null}
        {planning ? <DoctorNotesSection notes={insights.notes} today={today} /> : null}
        </>} />
      </View>

      <DoctorInvitationCard />
    </Screen>
  );
}

/** Un rappel de la journée : heure, médicaments, état (fait, à renseigner, à venir). Touché quand c'est l'heure : réponse. */
function ReminderRow({ slot, now, last, dateLabel }: { slot: DoseSlot; now: number; last: boolean; dateLabel?: string }) {
  const done = slot.doses.every((dose) => dose.status !== "PENDING" && dose.status !== "MISSED");
  const missed = slot.doses.some((dose) => dose.status === "NOT_TAKEN" || dose.status === "MISSED");
  const due = !done && slot.doses.some((dose) => isAnswerable(dose, now));
  const state = done
    ? missed ? { icon: { ios: "xmark.circle.fill", android: "cancel", web: "cancel" } as const, tone: "danger" as const, label: "Non pris" } : { icon: { ios: "checkmark.circle.fill", android: "check_circle", web: "check_circle" } as const, tone: "primary" as const, label: "Fait" }
    : due ? { icon: { ios: "bell.badge.fill", android: "notifications_active", web: "notifications_active" } as const, tone: "danger" as const, label: "À renseigner" }
      : { icon: { ios: "bell", android: "notifications", web: "notifications" } as const, tone: "indigo" as const, label: "À venir" };
  // Android : bande de couleur à gauche selon le statut (vert pris, ambre à prendre, rouge non pris, gris à venir).
  const stripe: Tone = done ? (missed ? "danger" : "primary") : due ? "accent" : "neutral";
  const row = (
    <View className="min-h-[60px] flex-row items-center gap-3 pl-4">
      {isAndroid ? <View style={{ position: "absolute", left: 0, top: 10, bottom: 10, width: 4, borderTopRightRadius: 4, borderBottomRightRadius: 4, backgroundColor: stripe === "accent" ? "#e5a54b" : tones[stripe].fg }} /> : null}
      <IconTile name={state.icon} tone={state.tone} size={32} />
      <View className={`flex-1 flex-row items-center gap-3 py-3 pr-4 ${last ? "" : "border-b border-[#e3ebe7]"}`}>
        <Text className="w-[52px] text-[16px] font-bold text-[#13302a]" style={{ fontVariant: ["tabular-nums"] }}>{slot.localTime}</Text>
        <View className="flex-1">
          <Text className="text-[14px] font-semibold text-[#13302a]" numberOfLines={1}>{slot.doses.map((dose) => dose.medication.brandName).join(", ")}</Text>
          <Text className="mt-0.5 text-[12px] text-[#5b6e67]">{dateLabel ? `${dateLabel} · ` : ""}{state.label}{slot.doses.some((dose) => dose.pendingSync) ? " · à envoyer" : ""}</Text>
        </View>
        {due ? <Icon name={{ ios: "chevron.right", android: "chevron_right", web: "chevron_right" }} size={13} color={colors.faint} /> : null}
      </View>
    </View>
  );
  if (!due) return row;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Répondre à la prise de ${slot.localTime}`} android_ripple={{ color: colors.primarySoft }} className="active:bg-[#f2f6f4]"
      onPress={() => { haptic.tap(); router.push({ pathname: "/dose-response", params: { slot: slot.scheduledAt, action: "open" } }); }}>
      {row}
    </Pressable>
  );
}
