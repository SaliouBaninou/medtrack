import "dotenv/config";
import express from "express";
import morgan from "morgan";
import cors from "cors";
import { toNodeHandler } from "better-auth/node";
import { requireAuthentication } from "./middleware/authentication.js";
import { auth } from "./lib/auth.js";
import routes from "./router/index.js";
import swaggerUi from "swagger-ui-express";
import { swaggerSpec } from "./config/swagger.js";
import { startDoseScheduler } from "./jobs/dose-scheduler.js";
import { requestContextMiddleware } from "./lib/request-context.js";
import { auditMutations } from "./services/audit.js";

const app = express();
// Derrière ngrok ou un proxy local, l'IP du client (journal d'audit) est celle transmise par X-Forwarded-For.
app.set("trust proxy", "loopback");
const port = process.env.PORT || 3001;

app.use(
  "/api-docs",
  swaggerUi.serve,
  swaggerUi.setup(swaggerSpec, {
    swaggerOptions: {
      persistAuthorization: true,
      withCredentials: true,
    },
    customSiteTitle: "MedTrack API - Swagger Docs",
  }),
);

app.use(morgan("dev"));
app.use(
  cors({
    origin: ["http://localhost:3000", "http://localhost:5173"],
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    credentials: true,
  }),
);
// Seuls les superadmins peuvent appeler directement l'endpoint Better Auth set-role.
// Les comptes admin disposent de cette permission uniquement pour les créations de médecins
// validées et limitées à leur établissement par les routes métier.
app.all("/api/auth/admin/set-role", requireAuthentication, (req, res, next) => {
  const roles = String(res.locals.user?.role ?? "").split(",").map((role) => role.trim());
  if (roles.includes("superadmin")) return next();
  return res.status(403).json({ success: false, message: "Cette opération est réservée au superadmin." });
}, toNodeHandler(auth));
app.all("/api/auth/admin/ban-user", requireAuthentication, (req, res, next) => {
  const roles = String(res.locals.user?.role ?? "").split(",").map((role) => role.trim());
  if (roles.includes("superadmin")) return next();
  return res.status(403).json({ success: false, message: "Cette opération est réservée au superadmin." });
}, toNodeHandler(auth));
app.all("/api/auth/admin/unban-user", requireAuthentication, (req, res, next) => {
  const roles = String(res.locals.user?.role ?? "").split(",").map((role) => role.trim());
  if (roles.includes("superadmin")) return next();
  return res.status(403).json({ success: false, message: "Cette opération est réservée au superadmin." });
}, toNodeHandler(auth));
app.all("/api/auth/*splat", toNodeHandler(auth));
app.use(express.json());
app.use("/api", requestContextMiddleware, auditMutations, routes);

/**
 * @openapi
 * /api/me:
 *   get:
 *     summary: Récupérer les informations de l'utilisateur connecté et sa session
 *     description: Retourne l'utilisateur authentifié (identifiant, email, nom, rôle) ainsi que les détails de la session active.
 *     tags:
 *       - Utilisateurs
 *     security:
 *       - bearerAuth: []
 *       - cookieAuth: []
 *     responses:
 *       200:
 *         description: Informations du compte et de la session récupérées avec succès
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/MeResponse'
 *       401:
 *         description: Non authentifié ou session invalide / expirée
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
app.get("/api/me", requireAuthentication, (req, res) => {
  return res.json({
    success: true,
    user: res.locals.user,
    session: res.locals.session,
  });
});

app.listen(port, () => {
  console.log(`Server: http://localhost:${port}`);
  console.log(`Swagger: http://localhost:${port}/api-docs`);
  startDoseScheduler();
});
