import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { APPOINTMENT_LABELS, rescheduleAppointmentReminders, upcomingAppointments, type Appointment } from "../lib/appointments";
import { getMyPatientId } from "../lib/doses";
import { cachedGet } from "../lib/offline-store";
import { resourcePaths } from "../lib/offline-resources";
import { ListGroup, ListRow, SectionHeader } from "./ui/primitives";

const when = (iso: string) => new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

/**
 * Mes rendez-vous à venir (lecture seule ; le patient s'adresse à son médecin pour les modifier).
 * `compact` (accueil) : seulement le prochain, et rien s'il n'y en a pas. Chaque affichage reprogramme les rappels.
 */
export function AppointmentsCard({ compact = false }: { compact?: boolean }) {
  const [items, setItems] = useState<Appointment[] | null>(null);
  useFocusEffect(useCallback(() => {
    let current = true;
    void getMyPatientId().then((id) => cachedGet<{ appointments: Appointment[] }>(resourcePaths.appointments(id))).then((result) => {
      if (!current) return;
      setItems(result.data.appointments);
      void rescheduleAppointmentReminders(result.data.appointments).catch(() => undefined);
    }).catch(() => undefined);
    return () => { current = false; };
  }, []));
  if (!items) return null;
  // Date figée à l'ouverture de l'écran : suffisant pour trier passés / à venir.
  const upcoming = upcomingAppointments(items);
  if (compact && !upcoming.length) return null;
  const shown = compact ? upcoming.slice(0, 1) : upcoming;
  const icon = { ios: "calendar", android: "event", web: "event" } as const;

  return <>
    <SectionHeader title={compact ? "Prochain rendez-vous" : `Mes rendez-vous (${upcoming.length})`} />
    <ListGroup footer={compact ? undefined : "Un rappel vous est envoyé la veille et 2 h avant. Pour déplacer un rendez-vous, contactez votre médecin."}>
      {shown.length ? shown.map((item, index) => <ListRow key={item.id} icon={icon} tone="primary" title={APPOINTMENT_LABELS[item.type]}
        subtitle={`${when(item.scheduledAt)}${item.location ? ` · ${item.location}` : ""} · ${item.professionalName}`} last={index === shown.length - 1} />)
        : <ListRow title="Aucun rendez-vous à venir" last />}
    </ListGroup>
  </>;
}
