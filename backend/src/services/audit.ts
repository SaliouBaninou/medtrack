import type { NextFunction, Request, Response } from "express";
import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { auditLog, doctor, hospitalAdmin, intern, patient } from "../db/schema.js";
import { currentRequest } from "../lib/request-context.js";
import type { AuthenticatedLocals } from "../middleware/authentication.js";
import type { GrantedAccess } from "./patient-access.policy.js";

/**
 * Journal d'audit généralisé (F32). Une entrée par action sensible, réussie ou refusée.
 * L'IP et la route sont prises dans le contexte de la requête ; écrire une entrée marque la requête comme
 * « déjà tracée », ce qui évite le doublon avec la trace générique des modifications (auditMutations).
 */
export type AuditEntry = {
  actorUserId?: string | null;
  actorRole?: string | null;
  patientId?: string | null;
  etablissementId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  outcome?: "SUCCESS" | "DENIED";
  reason?: string | null;
  /** IP explicite, hors requête Express (Better Auth). */
  ip?: string | null;
  metadata?: Record<string, unknown> | null;
};

type Actor = { id: string; role?: string | null };

export const actorOf = (user: Actor | undefined) => ({ actorUserId: user?.id ?? null, actorRole: user?.role ?? null });

/** Valeurs prêtes à insérer ; utile pour inclure l'entrée dans un `db.batch` avec l'action tracée. */
export const auditValues = (entry: AuditEntry): typeof auditLog.$inferInsert => {
  const context = currentRequest();
  if (context) context.audited = true;
  return {
    actorUserId: entry.actorUserId ?? null,
    actorRole: entry.actorRole?.slice(0, 60) ?? null,
    patientId: entry.patientId ?? null,
    etablissementId: entry.etablissementId ?? null,
    action: entry.action.slice(0, 50),
    entityType: entry.entityType.slice(0, 50),
    entityId: entry.entityId ?? null,
    outcome: entry.outcome ?? "SUCCESS",
    reason: entry.reason?.slice(0, 60) ?? null,
    ip: (entry.ip ?? context?.ip)?.slice(0, 64) ?? null,
    metadata: context ? { route: `${context.method} ${context.path}`, ...entry.metadata } : entry.metadata ?? null,
  };
};

export const auditStatement = (entry: AuditEntry) => db.insert(auditLog).values(auditValues(entry));

/** Marque la requête comme tracée avant une écriture différée (évite le doublon avec la trace générique). */
export const markAudited = () => {
  const context = currentRequest();
  if (context) context.audited = true;
};

/** Écrit une entrée sans jamais faire échouer la requête : une panne du journal est signalée dans les logs serveur. */
export const recordAudit = async (entry: AuditEntry) => {
  try {
    await auditStatement(entry);
  } catch (error) {
    console.error("Journal d'audit : entrée non enregistrée", entry.action, error);
  }
};

/** Établissement de rattachement : celui du patient concerné, sinon celui du profil professionnel de l'acteur. */
export const resolveEtablissement = async (userId: string | null, patientId: string | null): Promise<string | null> => {
  if (patientId) {
    const [row] = await db.select({ id: patient.etablissementId }).from(patient).where(eq(patient.id, patientId)).limit(1);
    if (row) return row.id;
  }
  if (!userId) return null;
  for (const table of [doctor, intern, hospitalAdmin] as const) {
    const [row] = await db.select({ id: table.etablissementId }).from(table).where(eq(table.userId, userId)).limit(1);
    if (row) return row.id;
  }
  const [own] = await db.select({ id: patient.etablissementId }).from(patient).where(eq(patient.userId, userId)).limit(1);
  return own?.id ?? null;
};

const MUTATIONS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const actionFor = { POST: "CREATE", PUT: "UPDATE", PATCH: "UPDATE", DELETE: "DELETE" } as Record<string, string>;

/**
 * Trace générique de toute modification authentifiée : la route, la cible et le résultat (réussi, ou refusé en 403).
 * Rien n'est écrit si la route a déjà tracé l'action elle-même, ni pour une erreur de saisie (400) ou serveur (5xx).
 */
export const auditMutations = (req: Request, res: Response<unknown, Partial<AuthenticatedLocals>>, next: NextFunction) => {
  if (!MUTATIONS.has(req.method)) return next();
  const context = currentRequest();
  res.on("finish", () => {
    const user = res.locals.user;
    if (!user || context?.audited) return;
    const status = res.statusCode;
    const outcome = status < 400 ? "SUCCESS" : status === 403 ? "DENIED" : null;
    if (!outcome) return;
    const params = req.params as Record<string, string | undefined>;
    const route = `${req.baseUrl}${req.route?.path ?? ""}`;
    const targetId = params.patientId ?? (route.startsWith("/api/patients/:id") ? params.id : undefined) ?? null;
    const self = !targetId && (route.startsWith("/api/patients/me") || (context?.path ?? "").startsWith("/api/patients/me"));
    void (async () => {
      // La trace est écrite après la réponse : le patient visé peut ne pas exister (refus) ; on ne le lie que s'il existe.
      const linkedPatient = self
        ? (await db.select({ id: patient.id }).from(patient).where(eq(patient.userId, user.id)).limit(1).catch(() => []))[0]?.id ?? null
        : targetId
          ? (await db.select({ id: patient.id }).from(patient).where(eq(patient.id, targetId)).limit(1).catch(() => []))[0]?.id ?? null
          : null;
      const etablissementId = await resolveEtablissement(user.id, linkedPatient).catch(() => null);
      try {
        await db.insert(auditLog).values({
          actorUserId: user.id, actorRole: user.role?.slice(0, 60) ?? null, patientId: linkedPatient, etablissementId,
          action: actionFor[req.method] ?? req.method, entityType: "API",
          entityId: params.id ?? params.patientId ?? null,
          outcome, reason: outcome === "DENIED" ? "FORBIDDEN" : null, ip: context?.ip?.slice(0, 64) ?? null,
          metadata: { route: `${req.method} ${route || context?.path}`, status },
        });
      } catch (error) {
        console.error("Journal d'audit : modification non tracée", req.method, route, error);
      }
    })();
  });
  return next();
};

/** Lecture des données d'un patient par un professionnel (médecin, stagiaire) ; le patient qui lit ses propres données n'est pas tracé. */
export const auditPatientRead = (access: GrantedAccess, actor: Actor | undefined, entityType: string, entityId?: string | null) =>
  access.as === "patient" ? Promise.resolve() : recordAudit({
    ...actorOf(actor), patientId: access.patientId, etablissementId: access.etablissementId, action: "READ", entityType, entityId: entityId ?? null,
  });
