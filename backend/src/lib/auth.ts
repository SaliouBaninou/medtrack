import { expo } from "@better-auth/expo";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { admin as adminPlugin } from "better-auth/plugins";
import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements } from "better-auth/plugins/admin/access";
import { emailOTP } from "better-auth/plugins/email-otp";
import { db } from "../db/index.js";
import schema from "../db/schema.js";
import { sendOtpEmail, sendPasswordResetEmail } from "../resend/email.js";
import { recordAudit, resolveEtablissement } from "../services/audit.js";

const statement = {
  ...defaultStatements,
  etablissement: ["create", "read", "update", "delete"],
} as const;

const accessControl = createAccessControl(statement);

export const superadminRole = accessControl.newRole({
  user: [...adminAc.statements.user, "impersonate-admins"],
  session: [...adminAc.statements.session],
  etablissement: ["create", "read", "update", "delete"],
});

export const adminRole = accessControl.newRole({
  user: ["set-role", "ban"],
  etablissement: ["create", "read", "update", "delete"],
});

export const patientRole = accessControl.newRole({
  etablissement: ["read"],
});

export const medecinRole = accessControl.newRole({
  etablissement: ["read"],
});

export const stagiaireRole = accessControl.newRole({
  etablissement: ["read"],
});

export const psychologueRole = accessControl.newRole({
  etablissement: ["read"],
});

export const auth = betterAuth({
  emailVerification: {
    sendOnSignUp: true,
  },
  database: drizzleAdapter(db, {
    provider: "pg",
    schema,
  }),
  socialProviders:
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? {
          google: {
            clientId: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
          },
        }
      : {},
  trustedOrigins: [
    "http://localhost:5173",
    "medtrack://",

    ...(process.env.NODE_ENV === "development"
      ? ["exp://", "exp://**", "exps://"]
      : []),
  ],
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    sendResetPassword: async ({ user, url }) => {
      await sendPasswordResetEmail({ to: user.email, url });
    },
    revokeSessionsOnPasswordReset: true,
  },
  plugins: [
    expo(),
    emailOTP({
      otpLength: 6,
      expiresIn: 600,
      allowedAttempts: 3,
      overrideDefaultEmailVerification: true,
      sendVerificationOTP: sendOtpEmail,
    }),
    adminPlugin({
      ac: accessControl,
      roles: {
        superadmin: superadminRole,
        admin: adminRole,
        patient: patientRole,
        medecin: medecinRole,
        stagiaire: stagiaireRole,
        psychologue: psychologueRole,
      },
      adminRoles: ["superadmin"],
      defaultRole: "patient",
    }),
  ],
  // Journal d'audit (F32) : chaque connexion réussie (création de session) et chaque tentative refusée.
  databaseHooks: {
    session: {
      create: {
        after: async (session) => {
          await recordAudit({
            actorUserId: session.userId, etablissementId: await resolveEtablissement(session.userId, null).catch(() => null),
            action: "SIGN_IN", entityType: "SESSION", entityId: session.id,
            ip: session.ipAddress ?? null, metadata: { userAgent: session.userAgent ?? null },
          });
        },
      },
    },
  },
  hooks: {
    after: createAuthMiddleware(async (ctx) => {
      if (!ctx.path.startsWith("/sign-in") && !ctx.path.startsWith("/email-otp/verify")) return;
      const returned = ctx.context.returned;
      if (!(returned instanceof APIError)) return;
      const body = (ctx.body ?? {}) as { email?: unknown };
      await recordAudit({
        action: "SIGN_IN", entityType: "SESSION", outcome: "DENIED",
        reason: String((returned.body as { code?: unknown } | undefined)?.code ?? returned.status),
        ip: ctx.request?.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
        metadata: { path: ctx.path, email: typeof body.email === "string" ? body.email.toLowerCase() : null },
      });
    }),
  },
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL,
});
