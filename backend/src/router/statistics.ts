import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { GABON_PROVINCES, hospitalAdmin } from "../db/schema.js";
import { requireAuthentication, requireRole, type AuthenticatedLocals } from "../middleware/authentication.js";
import { getRoles } from "../services/patient-access.policy.js";
import { buildStatistics } from "../services/statistics.js";
import { validate } from "../utils/schema-validator.js";

const router = Router();
const statisticsQuery = z.object({
  etablissementId: z.string().trim().min(1).optional(),
  province: z.enum(GABON_PROVINCES).optional(),
}).strict();

/**
 * Statistiques agrégées (F27). L'administrateur d'établissement ne voit que le sien ; le superadmin voit le pays,
 * peut filtrer par province ou établissement, et reçoit la comparaison par province et par établissement.
 */
router.get("/statistics", requireAuthentication, requireRole("admin"), validate({ query: statisticsQuery }), async (_req: Request, res: Response<unknown, Partial<AuthenticatedLocals> & { validatedQuery?: z.infer<typeof statisticsQuery> }>) => {
  try {
    const query = res.locals.validatedQuery ?? {};
    const superadmin = getRoles(res.locals.user!.role).includes("superadmin");
    if (superadmin) {
      const scope = { etablissementId: query.etablissementId, province: query.province };
      return res.json({ success: true, scope: { level: query.etablissementId ? "ETABLISSEMENT" : query.province ? "PROVINCE" : "NATIONAL", ...scope }, ...(await buildStatistics(scope, !query.etablissementId)) });
    }
    const [profile] = await db.select({ etablissementId: hospitalAdmin.etablissementId }).from(hospitalAdmin).where(eq(hospitalAdmin.userId, res.locals.user!.id)).limit(1);
    if (!profile) return res.status(403).json({ success: false, message: "Aucun établissement n'est rattaché à votre compte administrateur." });
    if (query.etablissementId && query.etablissementId !== profile.etablissementId) return res.status(403).json({ success: false, message: "Vous ne pouvez consulter que les statistiques de votre établissement." });
    const scope = { etablissementId: profile.etablissementId };
    return res.json({ success: true, scope: { level: "ETABLISSEMENT", ...scope }, ...(await buildStatistics(scope, false)) });
  } catch (error) {
    console.error("Statistiques indisponibles.", error);
    return res.status(500).json({ success: false, message: "Impossible de calculer les statistiques." });
  }
});

export default router;
