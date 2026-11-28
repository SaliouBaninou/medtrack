import { AsyncLocalStorage } from "node:async_hooks";
import type { NextFunction, Request, Response } from "express";

/** Contexte d'une requête HTTP, lisible partout pendant son traitement (journal d'audit : IP, route, entrée déjà écrite). */
export type RequestContext = { ip: string | null; method: string; path: string; audited: boolean };

const storage = new AsyncLocalStorage<RequestContext>();

export const currentRequest = () => storage.getStore();

export const requestContextMiddleware = (req: Request, _res: Response, next: NextFunction) => {
  storage.run({ ip: req.ip ?? null, method: req.method, path: req.originalUrl.split("?")[0] ?? req.originalUrl, audited: false }, next);
};
