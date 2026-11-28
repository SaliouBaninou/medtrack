-- Stagiaires (internes) et affectation patient -> stagiaire.
CREATE TABLE intern (
  id text PRIMARY KEY,
  user_id text NOT NULL UNIQUE CONSTRAINT "intern_user_id_user_id_fkey" REFERENCES "user"(id) ON DELETE CASCADE,
  etablissement_id text NOT NULL CONSTRAINT "intern_etablissement_id_etablissement_id_fkey" REFERENCES etablissement(id) ON DELETE CASCADE,
  training_level varchar(100) NOT NULL,
  department varchar(100) NOT NULL,
  phone varchar(20),
  status varchar(20) NOT NULL DEFAULT 'active',
  previous_role text NOT NULL DEFAULT 'patient',
  updated_at timestamp,
  created_at timestamp NOT NULL DEFAULT now(),
  deleted_at timestamp
);--> statement-breakpoint
CREATE INDEX "intern_etablissementId_idx" ON intern(etablissement_id);--> statement-breakpoint
CREATE TABLE patient_assignment (
  id text PRIMARY KEY,
  patient_id text NOT NULL CONSTRAINT "patient_assignment_patient_id_patient_id_fkey" REFERENCES patient(id) ON DELETE CASCADE,
  intern_id text NOT NULL CONSTRAINT "patient_assignment_intern_id_intern_id_fkey" REFERENCES intern(id) ON DELETE RESTRICT,
  etablissement_id text NOT NULL CONSTRAINT "patient_assignment_etablissement_id_etablissement_id_fkey" REFERENCES etablissement(id) ON DELETE RESTRICT,
  assigned_by_doctor_id text NOT NULL CONSTRAINT "patient_assignment_assigned_by_doctor_id_doctor_id_fkey" REFERENCES doctor(id) ON DELETE RESTRICT,
  started_at timestamp NOT NULL DEFAULT now(),
  ended_at timestamp,
  ended_by_user_id text CONSTRAINT "patient_assignment_ended_by_user_id_user_id_fkey" REFERENCES "user"(id) ON DELETE SET NULL
);--> statement-breakpoint
CREATE INDEX patient_assignment_patient_idx ON patient_assignment(patient_id);--> statement-breakpoint
CREATE INDEX patient_assignment_intern_idx ON patient_assignment(intern_id);--> statement-breakpoint
CREATE UNIQUE INDEX patient_assignment_active_unique ON patient_assignment(patient_id, intern_id) WHERE ended_at IS NULL;
