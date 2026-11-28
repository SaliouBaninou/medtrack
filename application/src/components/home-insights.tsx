import { Pressable, Text, View } from "react-native";
import { router } from "expo-router";
import { Card, Icon, IconTile, SectionHeader, cardShadow } from "./ui/primitives";
import { colors } from "./ui/theme";
import { daysBetween, perfectStreak, type DaySummary, type OtherIntakeSummary, type SideEffectNote, type TreatmentLine } from "../lib/home-insights";

const weekday = (date: string) =>
  new Intl.DateTimeFormat("fr-FR", { weekday: "narrow", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`)).toUpperCase();
const shortDate = (date: string) =>
  new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date.slice(0, 10)}T12:00:00Z`));

/** Pastille d'un jour : tout pris, en partie, rien, ou pas encore de prise évaluée. */
const dayTone = (day: DaySummary) => {
  if (!day.evaluated) return { bg: "#eef2f0", fg: colors.faint, icon: null };
  const done = day.taken + day.takenLate;
  if (done === day.evaluated) return { bg: colors.primary, fg: "#ffffff", icon: { ios: "checkmark", android: "check", web: "check" } as const };
  if (done === 0) return { bg: colors.dangerSoft, fg: colors.danger, icon: { ios: "xmark", android: "close", web: "close" } as const };
  return { bg: colors.accentSoft, fg: colors.accent, icon: null };
};

/** La semaine en un coup d'œil : une pastille par jour, l'observance sur 7 jours et la série sans oubli. */
export function WeekCard({ daily, weekRate, today }: { daily: DaySummary[]; weekRate: number | null; today: string }) {
  const week = daily.slice(-7);
  if (!week.length || weekRate === null) return null;
  const streak = perfectStreak(daily);
  return (
    <Card className="mt-4">
      <View className="flex-row items-baseline justify-between">
        <Text className="text-[16px] font-bold text-[#13302a]">Ma semaine</Text>
        <Text className="text-[13px] font-semibold text-[#075a51]">{Math.round(weekRate * 100)} % des prises effectuées</Text>
      </View>
      <View className="mt-3 flex-row justify-between">
        {week.map((day) => {
          const tone = dayTone(day);
          const done = day.taken + day.takenLate;
          return (
            <View key={day.date} className="items-center gap-1.5" accessible accessibilityLabel={`${shortDate(day.date)} : ${day.evaluated ? `${done} sur ${day.evaluated}` : "aucune prise évaluée"}`}>
              <View style={{ backgroundColor: tone.bg, borderWidth: day.date === today ? 2 : 0, borderColor: colors.primaryDark }} className="h-10 w-10 items-center justify-center rounded-full">
                {tone.icon ? <Icon name={tone.icon} size={13} color={tone.fg} /> : day.evaluated ? <Text style={{ color: tone.fg }} className="text-[12px] font-bold">{done}/{day.evaluated}</Text> : null}
              </View>
              <Text className={`text-[12px] font-semibold ${day.date === today ? "text-[#075a51]" : "text-[#5b6e67]"}`}>{weekday(day.date)}</Text>
            </View>
          );
        })}
      </View>
      {streak >= 2 ? (
        <View className="mt-3 flex-row items-center gap-2">
          <Icon name={{ ios: "flame.fill", android: "local_fire_department", web: "local_fire_department" }} size={13} color={colors.accent} />
          <Text className="text-[13px] text-[#5b6e67]"><Text className="font-bold text-[#13302a]">{streak} jours</Text> d’affilée sans oubli</Text>
        </View>
      ) : null}
    </Card>
  );
}

/** Traitements en cours : posologie, horaires, consignes du médecin et fin du traitement. */
export function TreatmentsSection({ lines, today }: { lines: TreatmentLine[]; today: string }) {
  if (!lines.length) return null;
  return <>
    <SectionHeader title="Mes traitements" />
    <View className="overflow-hidden rounded-[24px] bg-white" style={[cardShadow, { borderWidth: 1, borderColor: "#f0f4f2" }]}>
      {lines.map((line, index) => {
        const left = line.endDate ? daysBetween(today, line.endDate) : null;
        const end = !line.known ? null
          : left === null ? "Traitement au long cours"
            : left <= 0 ? "Dernier jour aujourd’hui"
              : `Jusqu’au ${shortDate(line.endDate!)} · encore ${left} jour${left > 1 ? "s" : ""}`;
        return (
          <View key={line.key} className="flex-row gap-3 pl-4">
            <View className="pt-3"><IconTile name={{ ios: "pills.fill", android: "medication", web: "medication" }} size={32} /></View>
            <View className={`flex-1 py-3 pr-4 ${index === lines.length - 1 ? "" : "border-b border-[#e3ebe7]"}`}>
              <Text className="text-[15px] font-semibold text-[#13302a]">{line.name}{line.detail ? <Text className="font-normal text-[#5b6e67]"> · {line.detail}</Text> : null}</Text>
              <Text className="mt-0.5 text-[13px] text-[#13302a]">{line.dose} · {line.times.join(", ")}</Text>
              {line.arvLine ? <Text className="mt-1 text-[12px] font-semibold text-[#4c5ea3]">Traitement antirétroviral · {line.arvLine === 1 ? "1re" : `${line.arvLine}e`} ligne</Text> : null}
              {line.instructions ? <Text className="mt-1 text-[13px] leading-[18px] text-[#075a51]">{line.instructions}</Text> : null}
              {end ? <Text className={`mt-1 text-[12px] ${left !== null && left <= 3 ? "font-semibold text-[#9a6514]" : "text-[#5b6e67]"}`}>{end}</Text> : null}
            </View>
          </View>
        );
      })}
    </View>
  </>;
}

const NOTE_WINDOW_DAYS = 30;

/** Retour du médecin sur les effets indésirables déclarés ces 30 derniers jours : sa note, ou « pas encore lu ». */
export function DoctorNotesSection({ notes, today }: { notes: SideEffectNote[]; today: string }) {
  const recent = notes.filter((note) => daysBetween(note.createdAt.slice(0, 10), today) <= NOTE_WINDOW_DAYS).slice(0, 3);
  if (!recent.length) return null;
  return <>
    <SectionHeader title="Vos déclarations" />
    <View className="gap-3">
      {recent.map((note) => (
        <View key={note.id} className="rounded-[24px] bg-white p-5" style={[cardShadow, { borderWidth: 1, borderColor: "#f0f4f2" }]}>
          <View className="flex-row items-center justify-between gap-2">
            <Text className="flex-1 text-[13px] font-semibold text-[#5b6e67]" numberOfLines={1}>{note.medicationName ?? "Effet indésirable"} · {shortDate(note.createdAt)}</Text>
            <Text className={`text-[12px] font-bold ${note.status === "REVIEWED" ? "text-[#0a7a6a]" : "text-[#5b6e67]"}`}>{note.status === "REVIEWED" ? "Lu par votre médecin" : "Pas encore lu"}</Text>
          </View>
          <Text className="mt-1 text-[14px] leading-[19px] text-[#13302a]" numberOfLines={2}>{note.description}</Text>
          {note.doctorNote ? (
            <View className="mt-3 flex-row gap-2 rounded-[16px] bg-[#e2f3ec] p-3.5">
              <Icon name={{ ios: "stethoscope", android: "medical_services", web: "medical_services" }} size={14} color={colors.primaryDark} />
              <Text className="flex-1 text-[13px] leading-[18px] text-[#075a51]">{note.doctorNote}</Text>
            </View>
          ) : null}
        </View>
      ))}
    </View>
  </>;
}

/** Ce que je prends en plus : invitation à le déclarer, ou résumé avec ce qui est à signaler au médecin. */
export function OtherIntakesCard({ intakes }: { intakes: OtherIntakeSummary[] }) {
  const flagged = intakes.filter((intake) => intake.attention).length;
  const subtitle = !intakes.length
    ? "Plantes, tisanes, médicaments sans ordonnance, alcool : dites-le à votre médecin."
    : flagged
      ? `${flagged} à signaler à votre médecin, sans arrêter votre traitement`
      : intakes.map((intake) => intake.name).join(", ");
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Ce que je prends en plus. ${subtitle}`} onPress={() => router.push("/other-intakes")}
      className="mt-4 flex-row items-center gap-3 rounded-[24px] bg-white p-5 active:opacity-80" style={[cardShadow, { borderWidth: 1, borderColor: "#f0f4f2" }]}>
      <IconTile name={flagged ? { ios: "exclamationmark.triangle.fill", android: "warning", web: "warning" } : { ios: "leaf.fill", android: "eco", web: "eco" }} tone={flagged ? "danger" : "primary"} size={40} />
      <View className="flex-1">
        <Text className="text-[15px] font-semibold text-[#13302a]">Ce que je prends en plus</Text>
        <Text className={`mt-0.5 text-[13px] ${flagged ? "font-semibold text-[#b42318]" : "text-[#5b6e67]"}`} numberOfLines={2}>{subtitle}</Text>
      </View>
      <Icon name={{ ios: "chevron.right", android: "chevron_right", web: "chevron_right" }} size={13} color={colors.faint} />
    </Pressable>
  );
}
