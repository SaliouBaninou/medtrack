import { authBaseURL, authClient } from "./auth-client";
import { Platform } from "react-native";

type ApiResponse = {
  message?: string;
  code?: string;
};

/**
 * Erreur d'appel à l'API. `code` n'est présent que si la réponse vient bien du backend MedTrack :
 * un 404 renvoyé par ngrok (tunnel coupé) ou un proxy n'en a pas.
 */
export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
    this.name = "ApiError";
  }
}

/** Le serveur n'a pas pu être joint : pas de réseau, délai dépassé, ou réponse qui ne vient pas du backend MedTrack. */
export class NetworkError extends Error {
  constructor(message = "Le serveur MedTrack est injoignable.") {
    super(message);
    this.name = "NetworkError";
  }
}

/**
 * Faut-il garder l'opération pour plus tard ? Oui si le serveur n'a pas répondu, ou si la réponse ne vient pas du
 * backend (404/502/503/504 de ngrok ou d'un proxy, sans `code`) ou s'il a eu une panne (5xx). Non pour un vrai refus métier.
 */
export const isUnreachable = (error: unknown) =>
  error instanceof NetworkError || (error instanceof ApiError && (error.status >= 500 || (error.status === 404 && !error.code)));

const REQUEST_TIMEOUT_MS = 12_000;

async function request<T extends ApiResponse>(method: "GET" | "POST" | "PUT" | "PATCH", path: string, body?: unknown): Promise<T> {
  const cookie = Platform.OS === "web" ? null : await authClient.getCookie();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(`${authBaseURL}/api/${path.replace(/^\//, "")}`, {
      method,
      headers: {
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
      },
      credentials: Platform.OS === "web" ? "include" : "omit",
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch {
    // Pas de réseau, serveur arrêté ou délai dépassé : fetch ne reçoit aucune réponse.
    throw new NetworkError();
  } finally {
    clearTimeout(timer);
  }

  const data = await response.json().catch(() => ({})) as T;
  if (!response.ok) {
    throw new ApiError(data.message || `La requête a échoué (${response.status}).`, response.status, data.code);
  }
  return data;
}

export const postApi = <T extends ApiResponse>(path: string, body: unknown) => request<T>("POST", path, body);
export const patchApi = <T extends ApiResponse>(path: string, body: unknown) => request<T>("PATCH", path, body);
export const putApi = <T extends ApiResponse>(path: string, body: unknown) => request<T>("PUT", path, body);
export const getApi = <T>(path: string) => request<T & ApiResponse>("GET", path);
