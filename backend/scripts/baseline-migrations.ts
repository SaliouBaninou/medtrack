/**
 * Marque comme « déjà appliquées » les migrations dont le contenu est déjà présent en base
 * (base créée avec `drizzle-kit push`, journal `drizzle.__drizzle_migrations` vide).
 *
 * Usage :
 *   npx tsx scripts/baseline-migrations.ts <dernier_dossier_deja_en_base>           # aperçu, n'écrit rien
 *   npx tsx scripts/baseline-migrations.ts <dernier_dossier_deja_en_base> --apply   # écrit dans le journal
 *
 * Drizzle identifie une migration appliquée par le nom de son dossier : toutes celles qui ont un nom
 * inférieur ou égal au dossier indiqué sont enregistrées, les suivantes seront appliquées par `drizzle-kit migrate`.
 */
import "dotenv/config";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { neon } from "@neondatabase/serverless";

const [lastApplied, flag] = process.argv.slice(2);
if (!lastApplied) {
  console.error("Indiquez le dernier dossier de migration déjà présent en base, par exemple 20261113120000_consultation_diagnosis.");
  process.exit(1);
}
const apply = flag === "--apply";
const folder = join(import.meta.dirname, "..", "drizzle");

const toMillis = (name: string) => Date.UTC(
  Number(name.slice(0, 4)), Number(name.slice(4, 6)) - 1, Number(name.slice(6, 8)),
  Number(name.slice(8, 10)), Number(name.slice(10, 12)), Number(name.slice(12, 14)),
);

const migrations = readdirSync(folder)
  .filter((name) => existsSync(join(folder, name, "migration.sql")))
  .sort((a, b) => a.localeCompare(b));

if (!migrations.includes(lastApplied)) {
  console.error(`Dossier inconnu : ${lastApplied}`);
  process.exit(1);
}

const sql = neon(process.env.DATABASE_URL!);
const journal = await sql`select name from drizzle.__drizzle_migrations`;
const known = new Set(journal.map((row) => row.name as string));

const toBaseline = migrations.filter((name) => name.localeCompare(lastApplied) <= 0 && !known.has(name));
const remaining = migrations.filter((name) => name.localeCompare(lastApplied) > 0 && !known.has(name));

console.log(`${apply ? "Enregistrement" : "Aperçu"} : ${toBaseline.length} migration(s) marquée(s) comme déjà appliquée(s)`);
toBaseline.forEach((name) => console.log(`  ✓ ${name}`));
console.log(`Restent à appliquer par drizzle-kit migrate : ${remaining.length}`);
remaining.forEach((name) => console.log(`  → ${name}`));

if (!apply) {
  console.log("\nAucune écriture. Relancez avec --apply pour enregistrer.");
  process.exit(0);
}

for (const name of toBaseline) {
  const query = readFileSync(join(folder, name, "migration.sql")).toString();
  const hash = createHash("sha256").update(query).digest("hex");
  await sql`insert into drizzle.__drizzle_migrations (hash, created_at, name, applied_at) values (${hash}, ${toMillis(name)}, ${name}, now())`;
}
console.log("Journal mis à jour.");
