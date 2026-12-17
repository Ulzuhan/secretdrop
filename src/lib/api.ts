/**
 * La API recibe el criptograma y los metadatos. La clave y el texto claro no pasan
 * por aquí jamás.
 */

import { syncServerClock } from "./time";

export interface SecretSummary {
  id: string;
  expiresAt: number;
  maxViews: number;
  viewCount: number;
  createdAt: number;
}

export interface CreatedSecret {
  id: string;
  expiresAt: number;
  maxViews: number;
}

export interface SecretPayload {
  id: string;
  ciphertext: string;
  iv: string;
  expiresAt: number;
  maxViews: number;
  viewCount: number;
  burned: boolean;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function errorOf(res: Response, fallback: string): Promise<ApiError> {
  const body = await res.json().catch(() => null);
  const message = body && typeof body.error === "string" ? body.error : fallback;
  return new ApiError(message, res.status);
}

export async function listSecrets(): Promise<SecretSummary[]> {
  const res = await fetch("/api/secrets", { headers: { accept: "application/json" } });
  if (!res.ok) throw await errorOf(res, "Could not load your secrets");
  const data = await res.json();
  if (!Array.isArray(data?.secrets)) throw new Error("Invalid secret list");
  syncServerClock(res.headers.get("date"));
  return data.secrets;
}

export interface CreationTicket {
  id: string;
  ticket: string;
  retryUntil: number;
}

export interface EncryptedRequest {
  ciphertext: string;
  iv: string;
  ttlHours: number;
  maxViews: number;
}

// Obtener un permiso no guarda ningún mensaje. No recurrir al POST de
// versiones antiguas si falta esta ruta: ese POST no reconoce reintentos.
export async function requestTicket(signal: AbortSignal): Promise<CreationTicket> {
  const res = await fetch("/api/creation-tickets", {
    method: "POST", signal, redirect: "error", cache: "no-store",
    headers: { accept: "application/json" },
  });
  if (!res.ok) throw await errorOf(res, "Could not start creation");
  syncServerClock(res.headers.get("date"));
  const data = await res.json();
  if (typeof data?.id !== "string" || !/^[A-Za-z0-9_-]{12}$/.test(data.id) ||
    !Number.isSafeInteger(data.retryUntil) || typeof data.ticket !== "string" ||
    !/^\d+\.[A-Za-z0-9_-]{43}$/.test(data.ticket) || data.ticket.split(".")[0] !== String(data.retryUntil)) {
    throw new Error("Invalid creation ticket");
  }
  return data;
}

export async function createSecret(
  body: EncryptedRequest, permit: CreationTicket, signal: AbortSignal,
): Promise<CreatedSecret> {
  const res = await fetch(`/api/secrets/${permit.id}`, {
    method: "PUT", signal, redirect: "error", cache: "no-store",
    headers: { "content-type": "application/json", accept: "application/json", "Idempotency-Key": permit.ticket },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await errorOf(res, "Could not create the secret");
  syncServerClock(res.headers.get("date"));
  const data = await res.json();
  // También una respuesta 2xx truncada o ajena deja la creación sin confirmar.
  if (data?.id !== permit.id || data.maxViews !== body.maxViews ||
    !Number.isSafeInteger(data.expiresAt) || data.expiresAt <= permit.retryUntil) {
    throw new Error("Invalid creation response");
  }
  return data;
}

export type Fetched =
  | { kind: "ok"; data: SecretPayload }
  | { kind: "burned" | "expired" | "missing" | "error"; message: string };

/**
 * Consume UNA vista. Se llama sólo con clave en mano: pedir el criptograma
 * gasta el secreto aunque luego no se pueda descifrar.
 */
export async function fetchSecret(id: string, signal: AbortSignal): Promise<Fetched> {
  const res = await fetch(`/api/secrets/${encodeURIComponent(id)}`, {
    signal, redirect: "error", cache: "no-store",
    headers: { accept: "application/json" },
  });
  if (res.ok) return { kind: "ok", data: await res.json() };
  const err = await errorOf(res, "Could not retrieve the secret");
  if (res.status === 404) return { kind: "missing", message: err.message };
  if (res.status === 410) {
    return /expired/i.test(err.message)
      ? { kind: "expired", message: err.message }
      : { kind: "burned", message: err.message };
  }
  return { kind: "error", message: err.message };
}

export async function signOut(): Promise<string> {
  const res = await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
  const next = res ? (await res.json().catch(() => ({}))).next : null;
  return typeof next === "string" && next ? next : "/";
}
