import { Linking, Text, View } from "react-native";
import type { CareTeam } from "../lib/care-team";
import { spokenCode } from "../lib/care-team";
import { Card, IconTile, ListGroup, ListRow, SectionHeader } from "./ui/primitives";

/** Code MedTrack, en grand : c'est lui que le patient donne à l'accueil de l'hôpital. */
export function PatientCodeCard({ name, team }: { name: string; team: CareTeam | null }) {
  return (
    <Card>
      <View className="flex-row items-center gap-3">
        <IconTile name={{ ios: "person.text.rectangle.fill", android: "badge", web: "badge" }} size={48} />
        <View className="flex-1">
          <Text className="text-[18px] font-bold text-[#13302a]">{name}</Text>
          {team ? <>
            <Text className="mt-1 text-[12px] font-semibold uppercase tracking-[0.6px] text-[#5b6e67]">Code MedTrack</Text>
            <Text selectable accessibilityLabel={`Code MedTrack ${spokenCode(team.code)}`} className="text-[22px] font-bold text-[#075a51]" style={{ fontVariant: ["tabular-nums"], letterSpacing: 1 }}>{team.code}</Text>
            {team.fileNumber ? <Text className="text-[13px] text-[#5b6e67]">N° de dossier de l’établissement : {team.fileNumber}</Text> : null}
          </> : null}
        </View>
      </View>
      {team ? <Text className="mt-3 text-[13px] leading-[18px] text-[#5b6e67]">Présentez ce code à l’accueil : il permet de retrouver votre dossier rapidement.</Text> : null}
    </Card>
  );
}

/** Mon équipe de soins : établissement (appel possible), médecin traitant et psychologue relié. Masqué tant que rien n'est connu. */
export function CareTeamSection({ team }: { team: CareTeam | null }) {
  if (!team || (!team.etablissement && !team.doctor && !team.psychologist)) return null;
  const hospital = team.etablissement;
  const rows = [
    hospital ? { key: "hospital", icon: { ios: "building.2.fill", android: "local_hospital", web: "local_hospital" } as const, tone: "primary" as const, title: hospital.name,
      subtitle: [hospital.address, hospital.city].filter(Boolean).join(", ") + (hospital.phone ? `\nTéléphone : ${hospital.phone}` : ""),
      onPress: hospital.phone ? () => void Linking.openURL(`tel:${hospital.phone.replace(/[^\d+]/g, "")}`) : undefined } : null,
    team.doctor ? { key: "doctor", icon: { ios: "stethoscope", android: "stethoscope", web: "stethoscope" } as const, tone: "indigo" as const, title: team.doctor.name,
      subtitle: ["Médecin traitant", team.doctor.specialty, team.doctor.department].filter(Boolean).join(" · ") } : null,
    team.psychologist ? { key: "psy", icon: { ios: "brain.head.profile", android: "psychology", web: "psychology" } as const, tone: "accent" as const, title: team.psychologist.name,
      subtitle: ["Psychologue", team.psychologist.title].filter(Boolean).join(" · ") } : null,
  ].filter((row) => row !== null);
  return <>
    <SectionHeader title="Mon équipe de soins" />
    <ListGroup footer={hospital?.phone ? "Touchez l’établissement pour l’appeler." : undefined}>
      {rows.map((row, index) => <ListRow key={row.key} icon={row.icon} tone={row.tone} title={row.title} subtitle={row.subtitle} chevron={Boolean(row.onPress)} onPress={row.onPress} last={index === rows.length - 1} />)}
    </ListGroup>
  </>;
}
