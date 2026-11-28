-- Isolation par établissement : chaque élément du dossier médical porte l'établissement qui l'a produit.

ALTER TABLE medical_history ADD COLUMN etablissement_id text CONSTRAINT "medical_history_etablissement_id_etablissement_id_fkey" REFERENCES etablissement(id) ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE patient_allergy ADD COLUMN etablissement_id text CONSTRAINT "patient_allergy_etablissement_id_etablissement_id_fkey" REFERENCES etablissement(id) ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE patient_diagnosis ADD COLUMN etablissement_id text CONSTRAINT "patient_diagnosis_etablissement_id_etablissement_id_fkey" REFERENCES etablissement(id) ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE consultation ADD COLUMN etablissement_id text CONSTRAINT "consultation_etablissement_id_etablissement_id_fkey" REFERENCES etablissement(id) ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE vital_sign ADD COLUMN etablissement_id text CONSTRAINT "vital_sign_etablissement_id_etablissement_id_fkey" REFERENCES etablissement(id) ON DELETE RESTRICT;--> statement-breakpoint

-- Reprise des données existantes : établissement du médecin auteur, puis du patient, puis du dossier médical.
UPDATE medical_history x SET etablissement_id = d.etablissement_id FROM doctor d WHERE d.user_id = x.created_by_user_id AND x.etablissement_id IS NULL;--> statement-breakpoint
UPDATE medical_history x SET etablissement_id = p.etablissement_id FROM patient p WHERE p.id = x.patient_id AND x.etablissement_id IS NULL AND p.etablissement_id IS NOT NULL;--> statement-breakpoint
UPDATE medical_history x SET etablissement_id = r.etablissement_id FROM medical_record r WHERE r.patient_id = x.patient_id AND x.etablissement_id IS NULL;--> statement-breakpoint
UPDATE patient_allergy x SET etablissement_id = d.etablissement_id FROM doctor d WHERE d.user_id = x.created_by_user_id AND x.etablissement_id IS NULL;--> statement-breakpoint
UPDATE patient_allergy x SET etablissement_id = p.etablissement_id FROM patient p WHERE p.id = x.patient_id AND x.etablissement_id IS NULL AND p.etablissement_id IS NOT NULL;--> statement-breakpoint
UPDATE patient_allergy x SET etablissement_id = r.etablissement_id FROM medical_record r WHERE r.patient_id = x.patient_id AND x.etablissement_id IS NULL;--> statement-breakpoint
UPDATE patient_diagnosis x SET etablissement_id = d.etablissement_id FROM doctor d WHERE d.user_id = x.created_by_user_id AND x.etablissement_id IS NULL;--> statement-breakpoint
UPDATE patient_diagnosis x SET etablissement_id = p.etablissement_id FROM patient p WHERE p.id = x.patient_id AND x.etablissement_id IS NULL AND p.etablissement_id IS NOT NULL;--> statement-breakpoint
UPDATE patient_diagnosis x SET etablissement_id = r.etablissement_id FROM medical_record r WHERE r.patient_id = x.patient_id AND x.etablissement_id IS NULL;--> statement-breakpoint
UPDATE consultation c SET etablissement_id = d.etablissement_id FROM doctor d WHERE c.doctor_id = d.id AND c.etablissement_id IS NULL;--> statement-breakpoint
UPDATE consultation x SET etablissement_id = p.etablissement_id FROM patient p WHERE p.id = x.patient_id AND x.etablissement_id IS NULL AND p.etablissement_id IS NOT NULL;--> statement-breakpoint
UPDATE consultation x SET etablissement_id = r.etablissement_id FROM medical_record r WHERE r.patient_id = x.patient_id AND x.etablissement_id IS NULL;--> statement-breakpoint
UPDATE vital_sign x SET etablissement_id = d.etablissement_id FROM doctor d WHERE d.user_id = x.created_by_user_id AND x.etablissement_id IS NULL;--> statement-breakpoint
UPDATE vital_sign x SET etablissement_id = p.etablissement_id FROM patient p WHERE p.id = x.patient_id AND x.etablissement_id IS NULL AND p.etablissement_id IS NOT NULL;--> statement-breakpoint
UPDATE vital_sign x SET etablissement_id = r.etablissement_id FROM medical_record r WHERE r.patient_id = x.patient_id AND x.etablissement_id IS NULL;--> statement-breakpoint

DO $$
DECLARE orphan_count integer;
BEGIN
  SELECT (SELECT count(*) FROM medical_history WHERE etablissement_id IS NULL) + (SELECT count(*) FROM patient_allergy WHERE etablissement_id IS NULL) + (SELECT count(*) FROM patient_diagnosis WHERE etablissement_id IS NULL) + (SELECT count(*) FROM consultation WHERE etablissement_id IS NULL) + (SELECT count(*) FROM vital_sign WHERE etablissement_id IS NULL) INTO orphan_count;
  IF orphan_count > 0 THEN
    RAISE EXCEPTION 'Migration interrompue : % ligne(s) du dossier médical sans établissement identifiable (patient non rattaché à un médecin). Rattachez ces patients ou supprimez ces lignes, puis relancez.', orphan_count;
  END IF;
END $$;--> statement-breakpoint

ALTER TABLE medical_history ALTER COLUMN etablissement_id SET NOT NULL;--> statement-breakpoint
CREATE INDEX medical_history_etablissement_idx ON medical_history(etablissement_id);--> statement-breakpoint
ALTER TABLE patient_allergy ALTER COLUMN etablissement_id SET NOT NULL;--> statement-breakpoint
CREATE INDEX patient_allergy_etablissement_idx ON patient_allergy(etablissement_id);--> statement-breakpoint
ALTER TABLE patient_diagnosis ALTER COLUMN etablissement_id SET NOT NULL;--> statement-breakpoint
CREATE INDEX patient_diagnosis_etablissement_idx ON patient_diagnosis(etablissement_id);--> statement-breakpoint
ALTER TABLE consultation ALTER COLUMN etablissement_id SET NOT NULL;--> statement-breakpoint
CREATE INDEX consultation_etablissement_idx ON consultation(etablissement_id);--> statement-breakpoint
ALTER TABLE vital_sign ALTER COLUMN etablissement_id SET NOT NULL;--> statement-breakpoint
CREATE INDEX vital_sign_etablissement_idx ON vital_sign(etablissement_id);
