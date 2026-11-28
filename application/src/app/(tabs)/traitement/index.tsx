import { useCallback, useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Segmented } from "../../../components/native/segmented";
import { DoseSlotCard } from "../../../components/dose-slot-card";
import { SyncBanner } from "../../../components/sync-banner";
import { haptic } from "../../../components/ui/haptics";
import { Columns, useResponsive } from "../../../components/ui/responsive";
import { Button, EmptyState, ErrorState, IconTile, LoadingState, Notice, Screen, SectionHeader, cardShadow, type IconName } from "../../../components/ui/primitives";
import type { Tone } from "../../../components/ui/theme";
import { getAlarmPermission, requestAlarmPermission, rescheduleDoseAlarms, type AlarmPermission } from "../../../lib/dose-alarms";
import { groupBySlot, isAnswerable } from "../../../lib/doses";
import { dayLabel, todayIn, usePlanning } from "../../../lib/use-planning";

type View_ = "today" | "upcoming";

export default function TreatmentScreen() {
  const { planning, loading, refreshing, error, reload } = usePlanning();
  const [view, setView] = useState<View_>("today");
  const [permission, setPermission] = useState<AlarmPermission>("granted");
  const [message, setMessage] = useState<string | null>(null);
  const { twoColumns } = useResponsive();

  useFocusEffect(useCallback(() => { void getAlarmPermission().then(setPermission); }, []));

  async function enableAlarms() {
    const result = await requestAlarmPermission();
    setPermission(result);
    if (result === "granted") { haptic.success(); if (planning) await rescheduleDoseAlarms(planning.doses); }
  }

  const answered = (problem?: string) => { setMessage(problem ?? null); void reload("silent"); };

  const doses = planning?.doses ?? [];
  const today = planning ? todayIn(planning.timeZone) : "";
  const overdue = groupBySlot(doses.filter((dose) => dose.localDate < today && isAnswerable(dose)));
  const todaySlots = groupBySlot(doses.filter((dose) => dose.localDate === today));
  const upcoming = groupBySlot(doses.filter((dose) => dose.localDate > today));
  const upcomingDays = [...new Set(upcoming.map((slot) => slot.localDate))].slice(0, 7);

  const todayContent = (
    <>
      {overdue.length > 0 && <>
        <SectionHeader title="À renseigner" />
        {overdue.map((slot) => <DoseSlotCard key={slot.scheduledAt} slot={slot} dateLabel={dayLabel(slot.localDate, { weekday: "long", day: "numeric", month: "short" })} onAnswered={answered} />)}
      </>}
      <SectionHeader title={planning ? dayLabel(today) : "Aujourd’hui"} />
      {todaySlots.length
        ? todaySlots.map((slot) => <DoseSlotCard key={slot.scheduledAt} slot={slot} onAnswered={answered} />)
        : <EmptyState icon={{ ios: "sun.max.fill", android: "wb_sunny", web: "wb_sunny" }} tone="accent" title="Rien aujourd’hui" message="Aucune prise n’est prévue aujourd’hui." />}
    </>
  );

  const upcomingContent = upcomingDays.length ? upcomingDays.map((date, dayIndex) => (
    <View key={date}>
      {/* Sur tablette, la colonne a déjà son titre « 7 prochains jours » : chaque jour devient un sous-titre. */}
      {twoColumns ? <Text className={`mb-2 px-1 text-[13px] font-semibold capitalize text-[#13302a] ${dayIndex === 0 ? "" : "mt-4"}`}>{dayLabel(date)}</Text> : <SectionHeader title={dayLabel(date)} />}
      <View className="overflow-hidden rounded-[22px] bg-white" style={[cardShadow, { borderWidth: 1, borderColor: "#f0f4f2" }]}>
        {upcoming.filter((slot) => slot.localDate === date).map((slot, index, list) => (
          <View key={slot.scheduledAt} className={`flex-row gap-4 px-4 py-4 ${index < list.length - 1 ? "border-b border-[#e3ebe7]" : ""}`}>
            <Text className="w-12 text-[15px] font-bold text-[#0a7a6a]" style={{ fontVariant: ["tabular-nums"] }}>{slot.localTime}</Text>
            <View className="flex-1 gap-0.5">
              {slot.doses.map((dose) => <Text key={dose.id} className="text-[14px] text-[#13302a]">{dose.medication.brandName} <Text className="text-[#5b6e67]">· {dose.doseQuantity} {dose.doseUnit}</Text></Text>)}
            </View>
          </View>
        ))}
      </View>
    </View>
  )) : <View className="mt-4"><EmptyState icon={{ ios: "calendar", android: "calendar_month", web: "calendar_month" }} title="Rien de prévu" message="Aucune prise prévue dans les 7 prochains jours." /></View>;

  return (
    <Screen refreshing={refreshing} onRefresh={() => void reload("refresh")}>
      <SyncBanner fromCache={planning?.source === "cache"} />
      {permission === "undetermined" || permission === "denied" ? (
        <View className="mb-4">
          <Notice tone="accent" icon={{ ios: "bell.slash.fill", android: "notifications_off", web: "notifications_off" }} title="Rappels désactivés"
            action={permission === "undetermined"
              ? <Button title="Activer les rappels" compact onPress={() => void enableAlarms()} />
              : <Button title="Ouvrir les réglages" variant="secondary" compact onPress={() => void Linking.openSettings()} />}>
            Autorisez les notifications pour être prévenu à l’heure de chaque prise, même sans connexion.
          </Notice>
        </View>
      ) : null}

      {/* Raccourcis toujours visibles, avant la liste des prises (avant : en bas de l'écran, faciles à manquer). */}
      <View className="mb-4 flex-row gap-3">
        {doses.length > 0 ? <QuickAction icon={{ ios: "exclamationmark.bubble.fill", android: "report", web: "report" }} tone="danger" title="Effet indésirable" subtitle="Le signaler à mon médecin" onPress={() => router.push("/side-effect")} /> : null}
        <QuickAction icon={{ ios: "leaf.fill", android: "eco", web: "eco" }} tone="primary" title="Je prends en plus" subtitle="Plantes, automédication…" onPress={() => router.push("/other-intakes")} />
      </View>

      {/* Tablette : aujourd'hui et les 7 prochains jours côte à côte, sans sélecteur. */}
      {!twoColumns ? (
        <Segmented<View_> accessibilityLabel="Période" value={view} onChange={setView}
          options={[{ value: "today", label: "Aujourd’hui" }, { value: "upcoming", label: "7 prochains jours" }]} />
      ) : null}

      {message ? <View className="mt-4"><Notice tone="danger" icon={{ ios: "exclamationmark.circle.fill", android: "error", web: "error" }}>{message}</Notice></View> : null}

      {loading ? <LoadingState label="Chargement de votre traitement…" />
        : error && !planning ? <View className="mt-4"><ErrorState message={error} onRetry={() => void reload()} /></View>
          : doses.length === 0 ? <View className="mt-4"><EmptyState icon={{ ios: "pills.fill", android: "medication", web: "medication" }} title="Aucune prise prévue" message="Quand votre médecin vous prescrira un traitement, vos prises et leurs rappels apparaîtront ici." /></View>
            : twoColumns ? <Columns left={todayContent} right={<><SectionHeader title="7 prochains jours" />{upcomingContent}</>} />
              : view === "today" ? todayContent : upcomingContent}
    </Screen>
  );
}

/** Raccourci en tuile : grande zone tactile, titre et précision courte. */
function QuickAction({ icon, tone, title, subtitle, onPress }: { icon: IconName; tone: Tone; title: string; subtitle: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title} : ${subtitle}`} onPress={() => { haptic.tap(); onPress(); }} android_ripple={{ color: "#e2f3ec" }}
      className="min-h-[100px] flex-1 justify-between rounded-[22px] bg-white p-4 active:scale-[0.98] active:bg-[#f2f6f4]" style={[cardShadow, { borderWidth: 1, borderColor: "#f0f4f2" }]}>
      <IconTile name={icon} tone={tone} size={36} />
      <View className="mt-2.5">
        <Text className="text-[16px] font-bold text-[#13302a]">{title}</Text>
        <Text className="mt-0.5 text-[12px] leading-[16px] text-[#5a7068]">{subtitle}</Text>
      </View>
    </Pressable>
  );
}
