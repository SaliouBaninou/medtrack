import { Router } from "express";
import { requireAuthentication, requireRole } from "../middleware/authentication.js";
import { validate } from "../utils/schema-validator.js";
import { auditListQuery, consentChoiceBody, deleteAccountBody } from "../zod-schema/privacy.js";
import { deleteMyAccount, exportMyData, getConsentTexts, getMyConsents, listAuditLogs, updateMyConsents } from "../controllers/privacy-controller.js";

const router = Router();

// Consentement (F39) : texte en vigueur, état et choix du patient.
router.get("/consents/current", getConsentTexts);
router.get("/patients/me/consents", requireAuthentication, requireRole("patient"), getMyConsents);
router.put("/patients/me/consents", requireAuthentication, requireRole("patient"), validate({ body: consentChoiceBody }), updateMyConsents);

// Export des données personnelles (F39).
router.get("/patients/me/export", requireAuthentication, requireRole("patient"), exportMyData);

// Suppression du compte par le patient : anonymisation, sans suppression physique des données de santé.
router.post("/patients/me/delete-account", requireAuthentication, requireRole("patient"), validate({ body: deleteAccountBody }), deleteMyAccount);

// Journal d'audit (F32) : administrateur d'établissement et superadmin.
router.get("/audit-logs", requireAuthentication, requireRole("admin"), validate({ query: auditListQuery }), listAuditLogs);

export default router;
