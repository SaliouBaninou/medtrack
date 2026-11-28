import { useCallback, useState } from "react";
import { Linking, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Segmented } from "../../../components/native/segmented";
import { DoseSlotCard } from "../../../components/dose-slot-card";
import { SyncBanner } from "../../../components/sync-banner";
import { haptic } from "../../../components/ui/haptics";
import { Columns, useResponsive } from "../../../components/ui/responsive";
import { Button, EmptyState, ErrorState, LoadingState, Notice, Screen, SectionHeader } from "../../../components/ui/primitives";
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
      <View className="overflow-hidden rounded-[22px] bg-white">
        {upcoming.filter((slot) => slot.localDate === date).map((slot, index, list) => (
          <View key={slot.scheduledAt} className={`flex-row gap-4 px-4 py-3.5 ${index < list.length - 1 ? "border-b border-[#e3ebe7]" : ""}`}>
            <Text className="w-12 text-[15px] font-bold text-[#0a7a6a]" style={{ fontVariant: ["tabular-nums"] }}>{slot.localTime}</Text>
            <View className="flex-1 gap-0.5">
              {slot.doses.map((dose) => <Text key={dose.id} className="text-[14px] text-[#13302a]">{dose.medication.brandName} <Text className="text-[#667a73]">· {dose.doseQuantity} {dose.doseUnit}</Text></Text>)}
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
      {doses.length > 0 && (
        <View className="mt-8 w-full max-w-[420px] self-center">
          <Button title="Signaler un effet indésirable" variant="secondary" icon={{ ios: "exclamationmark.bubble", android: "report", web: "report" }} onPress={() => router.push("/side-effect")} />
        </View>
      )}
      <View className={`${doses.length > 0 ? "mt-3" : "mt-8"} w-full max-w-[420px] self-center`}>
        <Button title="Ce que je prends en plus" variant="secondary" icon={{ ios: "leaf.fill", android: "eco", web: "eco" }} onPress={() => router.push("/other-intakes")} />
      </View>
    </Screen>
  );
}
