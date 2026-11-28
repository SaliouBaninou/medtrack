import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { ApiError, isUnreachable } from "../../../lib/api";
import { getMyPatientId } from "../../../lib/doses";
import { cachedGet } from "../../../lib/offline-store";
import { resourcePaths } from "../../../lib/offline-resources";
import { CachedNotice } from "../../../components/cached-notice";
import { HivLabsCard } from "../../../components/hiv-labs-card";
import { AppointmentsCard } from "../../../components/appointments-card";
import { Columns } from "../../../components/ui/responsive";
import { Card, ErrorState, IconTile, ListGroup, ListRow, LoadingState, Notice, Screen, SectionHeader, type IconName } from "../../../components/ui/primitives";
import type { Tone } from "../../../components/ui/theme";

type RecordResponse = {
  patient: { patient: { id: string; dateOfBirth: string; gender: string; phone: string; residence: string }; user: { name: string; email: string } };
  record: { recordNumber: string; createdAt: string } | null;
  histories: { id: string; description: string; type: string; status: string; startedAt: string | null }[];
  consultations: { consultation: { id: string; occurredAt: string; reason: string; diagnosticHypothesis: string | null; conclusion: string | null }; doctorName: string }[];
  diagnoses: { id: string; name: string; certainty: string; status: string; diagnosedAt: string | null }[];
  vitalSigns: { id: string; measurementType: string; value: string; unit: string; measuredAt: string }[];
};

const dateLabel = (date?: string | null) => date ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(date)) : "Date non renseignée";

/** Dossier médical en lecture seule (F37) : le patient consulte, seul le médecin modifie. */
export default function MedicalRecordScreen() {
  const [data, setData] = useState<RecordResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Date de la copie locale affichée hors connexion (null = données à jour du serveur).
  const [cachedAt, setCachedAt] = useState<string | null>(null);

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true); else setLoading(true);
    setError(null);
    try {
      const patientId = await getMyPatientId();
      const result = await cachedGet<RecordResponse>(resourcePaths.medicalRecord(patientId));
      setData(result.data);
      setCachedAt(result.fromCache ? result.savedAt : null);
    } catch (cause) {
      setError(cause instanceof ApiError && !isUnreachable(cause) ? cause.message : "Pas de connexion, et votre dossier n’a pas encore été enregistré sur ce téléphone.");
    } finally {
      setLoading(false); setRefreshing(false);
    }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      {loading && !data ? <LoadingState label="Chargement du dossier…" />
        : error && !data ? <ErrorState message={error} onRetry={() => void load()} />
          : data ? <>
            <CachedNotice savedAt={cachedAt} />
            {/* Tablette : identité et consultations à gauche ; diagnostics, antécédents et constantes à droite. */}
            <Columns alignHeaders="right" left={<>
              <Card>
                <View className="flex-row items-center gap-3">
                  <IconTile name={{ ios: "person.text.rectangle.fill", android: "badge", web: "badge" }} size={48} />
                  <View className="flex-1">
                    <Text className="text-[18px] font-bold text-[#13302a]">{data.patient.user.name}</Text>
                    <Text className="mt-0.5 text-[13px] text-[#667a73]">{data.record ? `Dossier n° ${data.record.recordNumber}` : "Dossier non initialisé"}</Text>
                  </View>
                </View>
              </Card>

              <HivLabsCard />

              <AppointmentsCard />

              <SectionHeader title="Identité" />
              <ListGroup>
                <ListRow title="Date de naissance" value={dateLabel(data.patient.patient.dateOfBirth)} />
                <ListRow title="Genre" value={data.patient.patient.gender || "Non renseigné"} />
                <ListRow title="Téléphone" value={data.patient.patient.phone || "Non renseigné"} />
                <ListRow title="Résidence" value={data.patient.patient.residence || "Non renseignée"} last />
              </ListGroup>

              <RecordSection title="Consultations" icon={{ ios: "stethoscope", android: "stethoscope", web: "stethoscope" }} tone="primary"
                items={data.consultations.map(({ consultation, doctorName }) => ({ id: consultation.id, title: consultation.reason, subtitle: `${dateLabel(consultation.occurredAt)} · ${doctorName}${consultation.conclusion ? `\n${consultation.conclusion}` : ""}` }))} />
              </>} right={<>
              <RecordSection title="Diagnostics" icon={{ ios: "heart.text.square.fill", android: "monitor_heart", web: "monitor_heart" }} tone="indigo"
                items={data.diagnoses.map((item) => ({ id: item.id, title: item.name, subtitle: `${item.certainty === "CONFIRMED" ? "Confirmé" : "Suspecté"} · ${dateLabel(item.diagnosedAt)}` }))} />
              <RecordSection title="Antécédents" icon={{ ios: "clock.arrow.circlepath", android: "history", web: "history" }} tone="accent"
                items={data.histories.map((item) => ({ id: item.id, title: item.description, subtitle: `${item.type} · ${dateLabel(item.startedAt)}` }))} />
              <RecordSection title="Constantes" icon={{ ios: "waveform.path.ecg", android: "vital_signs", web: "monitor_heart" }} tone="danger"
                items={data.vitalSigns.map((item) => ({ id: item.id, title: item.measurementType, subtitle: dateLabel(item.measuredAt), value: `${item.value} ${item.unit}` }))} />
            </>} />

            <View className="mt-6">
              <Notice tone="neutral" icon={{ ios: "lock.fill", android: "lock", web: "lock" }}>Ces informations sont en consultation seule. Demandez à votre médecin pour toute correction.</Notice>
            </View>
          </> : null}
    </Screen>
  );
}

function RecordSection({ title, icon, tone, items }: { title: string; icon: IconName; tone: Tone; items: { id: string; title: string; subtitle: string; value?: string }[] }) {
  return <>
    <SectionHeader title={`${title} (${items.length})`} />
    <ListGroup>
      {items.length
        ? items.map((item, index) => <ListRow key={item.id} icon={icon} tone={tone} title={item.title} subtitle={item.subtitle} value={item.value} last={index === items.length - 1} />)
        : <ListRow title="Aucune information enregistrée" last />}
    </ListGroup>
  </>;
}
