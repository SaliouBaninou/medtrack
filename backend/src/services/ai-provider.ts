import type { z } from "zod";
import { isPrivateHost } from "./ai-context.rules.js";

/**
 * Moteur d'IA auto-hébergé (P5) : Ollama, llama.cpp server ou vLLM, via l'API « compatible OpenAI »
 * (`POST {AI_BASE_URL}/chat/completions`). Aucune donnée ne sort des serveurs de MedTrack : une adresse publique est refusée.
 *
 *   AI_BASE_URL=http://localhost:11434/v1   (Ollama)
 *   AI_MODEL=qwen2.5:3b
 *   AI_API_KEY=                             (facultatif, si le moteur en exige une)
 *   AI_TIMEOUT_MS=120000                    (facultatif)
 */

export class AiUnavailableError extends Error {}
export class AiInvalidAnswerError extends Error {}

export type AiStatus = { configured: true; model: string } | { configured: false; reason: string };

const config = () => {
  const baseUrl = process.env.AI_BASE_URL?.trim().replace(/\/+$/, "");
  const model = process.env.AI_MODEL?.trim();
  return { baseUrl, model, apiKey: process.env.AI_API_KEY?.trim() || null, timeoutMs: Number(process.env.AI_TIMEOUT_MS) || 120_000 };
};

export const aiStatus = (): AiStatus => {
  const { baseUrl, model } = config();
  if (!baseUrl || !model) return { configured: false, reason: "L’assistant d’IA n’est pas configuré sur ce serveur." };
  let host: string;
  try { host = new URL(baseUrl).hostname; } catch { return { configured: false, reason: "Adresse de l’assistant d’IA invalide (AI_BASE_URL)." }; }
  if (!isPrivateHost(host)) return { configured: false, reason: "L’assistant d’IA doit être hébergé sur les serveurs de MedTrack : adresse publique refusée." };
  return { configured: true, model };
};

type ChatMessage = { role: "system" | "user"; content: string };

const callOnce = async (messages: ChatMessage[]): Promise<string> => {
  const { baseUrl, model, apiKey, timeoutMs } = config();
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) },
      body: JSON.stringify({ model, messages, temperature: 0.2, stream: false, response_format: { type: "json_object" } }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new AiUnavailableError(error instanceof Error && error.name === "TimeoutError" ? "L’assistant d’IA a mis trop de temps à répondre." : "L’assistant d’IA est injoignable.");
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error("Assistant d'IA : réponse", response.status, detail.slice(0, 500));
    throw new AiUnavailableError(response.status === 404 ? "Le modèle d’IA configuré est introuvable sur le serveur." : "L’assistant d’IA a renvoyé une erreur.");
  }
  const body = await response.json().catch(() => null) as { choices?: { message?: { content?: string } }[] } | null;
  const content = body?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) throw new AiInvalidAnswerError("Réponse vide de l’assistant d’IA.");
  return content;
};

/** Extrait le premier objet JSON du texte (un petit modèle peut l'entourer de ```json). */
const parseJson = (text: string): unknown => {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
};

/**
 * Demande une réponse JSON conforme au schéma. Une réponse non conforme est redemandée une fois ;
 * au second échec, une erreur est renvoyée : rien n'est inventé à la place de l'assistant.
 */
export const aiJson = async <T>(system: string, user: string, schema: z.ZodType<T>): Promise<{ answer: T; model: string }> => {
  const status = aiStatus();
  if (!status.configured) throw new AiUnavailableError(status.reason);
  const messages: ChatMessage[] = [{ role: "system", content: system }, { role: "user", content: user }];
  for (let attempt = 0; attempt < 2; attempt++) {
    const parsed = schema.safeParse(parseJson(await callOnce(messages)));
    if (parsed.success) return { answer: parsed.data, model: status.model };
  }
  throw new AiInvalidAnswerError("L’assistant d’IA n’a pas produit de réponse exploitable. Réessayez.");
};
