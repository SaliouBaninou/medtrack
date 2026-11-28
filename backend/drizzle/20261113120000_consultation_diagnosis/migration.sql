ALTER TABLE consultation
  ADD COLUMN diagnosis_id text REFERENCES patient_diagnosis(id) ON DELETE SET NULL;

CREATE INDEX consultation_diagnosis_idx ON consultation(diagnosis_id);
