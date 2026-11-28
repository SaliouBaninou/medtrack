import { createAccessControl } from "better-auth/plugins/access";
import {
  adminAc,
  defaultStatements,
} from "better-auth/plugins/admin/access";

export const statement = {
  ...defaultStatements,
  etablissement: ["create", "read", "update", "delete"],
} as const;

export const accessControl = createAccessControl(statement);

export const superadminRole = accessControl.newRole({
  user: [...adminAc.statements.user, "impersonate-admins"],
  session: [...adminAc.statements.session],
  etablissement: ["create", "read", "update", "delete"],
});

// Doit rester identique à backend/src/lib/auth.ts.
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
