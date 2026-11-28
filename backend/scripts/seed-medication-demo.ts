import "dotenv/config";
import { randomUUID } from "node:crypto";
import { like } from "drizzle-orm";
import { db } from "../src/db/index.js";
import { activeIngredient, drugInformationSource, drugInteraction, medication, medicationIngredient } from "../src/db/schema.js";

const databaseUrl = process.env.DATABASE_URL ?? "";
const isLocalOrTest = /localhost|127\\.0\\.0\\.1|\\.test\\b|_test\\b/i.test(databaseUrl);
let isNeonHost = false;
try {
  isNeonHost = new URL(databaseUrl).hostname.endsWith(".neon.tech");
} catch {
  // Une URL absente/invalide échouera aussi au contrôle local ci-dessous.
}
const neonTestExplicitlyConfirmed =
  process.env.MEDTRACK_CONFIRM_NEON_TEST_DATABASE === "I_CONFIRM_THIS_IS_NON_PRODUCTION";
const allowedTarget = isLocalOrTest || (isNeonHost && neonTestExplicitlyConfirmed);
if (process.env.MEDTRACK_ENABLE_DEMO_DRUG_DATA !== "true" || !allowedTarget || process.env.NODE_ENV === "production") {
  throw new Error("Refus d'injecter les données fictives : définissez MEDTRACK_ENABLE_DEMO_DRUG_DATA=true. Pour Neon, ajoutez MEDTRACK_CONFIRM_NEON_TEST_DATABASE=I_CONFIRM_THIS_IS_NON_PRODUCTION après avoir vérifié qu'il s'agit bien d'une branche/base non-production. NODE_ENV=production reste interdit.");
}

const alreadySeeded = await db.select({ id: medication.id }).from(medication).where(like(medication.externalCode, "DEMO-ONLY-%")).limit(1);
if (alreadySeeded.length) throw new Error("Le jeu de données de démonstration existe déjà. Supprimez-le manuellement dans une base de test dédiée avant de le réinjecter.");

const warning = "DONNÉE FICTIVE DE TEST — ne décrit aucun médicament réel et ne doit jamais guider une décision clinique.";
const sourceId = randomUUID();
await db.insert(drugInformationSource).values({
  id: sourceId,
  name: "Source synthétique MedTrack — données de démonstration",
  publisher: "MedTrack (jeu de test, non documentaire)",
  documentType: "TEST_FIXTURE",
  reference: "Aucune référence médicale. Contenu artificiel généré uniquement pour vérifier l'interface.",
  license: "Données fictives internes, non cliniques.",
  status: "PENDING_REVIEW",
});

const ingredients = Array.from({ length: 20 }, (_, index) => ({
  id: randomUUID(),
  normalizedName: `demo-fictif-substance-${String(index + 1).padStart(2, "0")}`,
  synonyms: [`DEMO-ONLY-SUBSTANCE-${String(index + 1).padStart(2, "0")}`],
  description: warning,
  status: "PENDING_REVIEW",
}));
await db.insert(activeIngredient).values(ingredients);

const medications = ingredients.map((ingredient, index) => ({
  id: randomUUID(),
  brandName: `DEMO FICTIF — Médicament ${String(index + 1).padStart(2, "0")}`,
  inn: ingredient.normalizedName,
  externalCode: `DEMO-ONLY-${String(index + 1).padStart(2, "0")}`,
  manufacturer: "Fabricant fictif de test",
  country: "Donnée non applicable — test",
  status: "ACTIVE",
  form: "Présentation fictive de test",
  information: warning,
}));
await db.insert(medication).values(medications);
await db.insert(medicationIngredient).values(medications.map((item, index) => ({
  medicationId: item.id,
  ingredientId: ingredients[index]!.id,
  quantity: null,
  unit: null,
})));

const testSeverity = ["CONTRAINDICATED", "NOT_RECOMMENDED", "PRECAUTION", "CONSIDER", "INSUFFICIENT_DATA"] as const;
const interactions = Array.from({ length: 10 }, (_, index) => {
  const [first, second] = [ingredients[index * 2]!, ingredients[index * 2 + 1]!];
  const [ingredientAId, ingredientBId] = first.id < second.id ? [first.id, second.id] : [second.id, first.id];
  return {
    id: randomUUID(), ingredientAId, ingredientBId,
    interactionType: "OTHER",
    severity: testSeverity[index % testSeverity.length]!,
    description: `TEST UNIQUEMENT — interaction artificielle ${index + 1}. Aucun mécanisme ni effet clinique réel n'est affirmé. ${warning}`,
    mechanism: warning,
    clinicalConsequence: warning,
    recommendation: "Aucune recommandation clinique. Entrée artificielle réservée au test d'affichage.",
    conditions: "TEST ONLY",
    sourceId,
    status: "PENDING_REVIEW",
  };
});
await db.insert(drugInteraction).values(interactions);

console.info(JSON.stringify({
  message: "Jeu de démonstration fictif créé. Ne pas utiliser en clinique.",
  medications: medications.length,
  activeIngredients: ingredients.length,
  interactions: interactions.length,
  sourceId,
  fixturePrefix: "DEMO-ONLY-",
}, null, 2));
process.exit(0);
