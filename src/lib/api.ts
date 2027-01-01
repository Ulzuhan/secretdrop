/**
 * La API recibe el criptograma y los metadatos. La clave y el texto claro no pasan
 * por aquí jamás.
 */

import { generateReadAttempt } from "./crypto";
import { syncServerClock } from "./time";

export type LinkState = "opened" | "unopened" | "revoked" | "spent" | "expired";
export interface SecretSummary {
  state: LinkState;
  closedAt?: number;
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

function panelHeaders() {
  const view = document.getElementById("app")?.dataset.panelId;
  if (!view) throw new ApiError("Account changed", 401);
  return { accept: "application/json", "X-SecretDrop-Panel": view };
}

// Desestructurar el contrato explícito. Ni siquiera ante una respuesta
// inesperada queremos propagar datos ajenos al panel.
export function readSummary(row: SecretSummary): SecretSummary {
  const { id, createdAt, expiresAt, viewCount, maxViews, state, closedAt } = row;
  if (
    typeof id !== "string" ||
    !/^[A-Za-z0-9_-]{12}$/.test(id) ||
    !Number.isSafeInteger(createdAt) ||
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= createdAt ||
    createdAt < 0 ||
    expiresAt > 8.64e15 ||
    !Number.isInteger(viewCount) ||
    !Number.isInteger(maxViews) ||
    maxViews < 1 ||
    maxViews > 10 ||
    viewCount < 0 ||
    viewCount > maxViews ||
    !["opened", "unopened", "spent", "expired", "revoked"].includes(state) ||
    (state === "unopened" && viewCount !== 0) ||
    (state === "opened" && (!viewCount || viewCount >= maxViews)) ||
    (closedAt !== undefined && (!Number.isSafeInteger(closedAt) || closedAt < 0 || closedAt > 8.64e15)) ||
    (state === "revoked" && !closedAt)
  )
    throw new Error("Invalid link summary");
  return { id, createdAt, expiresAt, viewCount, maxViews, state, closedAt };
}

export async function listSecrets(signal: AbortSignal): Promise<{ items: SecretSummary[]; now: number }> {
  const res = await fetch("/api/account/secrets", {
    signal,
    headers: panelHeaders(),
    redirect: "error",
    cache: "no-store",
  });
  if (!res.ok) throw await errorOf(res, "Could not load your secrets");
  const data = await res.json();
  if (!Array.isArray(data?.secrets) || !Number.isSafeInteger(data?.now) || data.now <= 0 || data.now > 8.64e15)
    throw new Error("Invalid secret list");
  const items: SecretSummary[] = data.secrets.map(readSummary);
  if (new Set(items.map((s) => s.id)).size !== items.length) throw new Error("Duplicated link summary");
  syncServerClock(data.now);
  return { items, now: data.now };
}

export async function revokeLink(id: string, signal: AbortSignal): Promise<SecretSummary> {
  if (!/^[A-Za-z0-9_-]{12}$/.test(id)) throw new Error("Invalid identifier");
  const res = await fetch(`/api/account/secrets/${id}/revoke`, {
    method: "POST",
    signal,
    headers: panelHeaders(),
    redirect: "error",
    cache: "no-store",
  });
  if (!res.ok) throw await errorOf(res, "Could not revoke link");
  const data = readSummary((await res.json()).secret);
  if (data.id !== id || data.state !== "revoked") throw new Error("Unconfirmed revocation");
  syncServerClock(res.headers.get("date"));
  return data;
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
    method: "POST",
    signal,
    redirect: "error",
    cache: "no-store",
    headers: panelHeaders(),
  });
  if (!res.ok) throw await errorOf(res, "Could not start creation");
  syncServerClock(res.headers.get("date"));
  const data = await res.json();
  if (
    typeof data?.id !== "string" ||
    !/^[A-Za-z0-9_-]{12}$/.test(data.id) ||
    !Number.isSafeInteger(data.retryUntil) ||
    typeof data.ticket !== "string" ||
    !/^\d+\.[A-Za-z0-9_-]{43}$/.test(data.ticket) ||
    data.ticket.split(".")[0] !== String(data.retryUntil)
  ) {
    throw new Error("Invalid creation ticket");
  }
  return data;
}

export async function createSecret(
  body: EncryptedRequest,
  permit: CreationTicket,
  signal: AbortSignal,
): Promise<CreatedSecret> {
  const res = await fetch(`/api/secrets/${permit.id}`, {
    method: "PUT",
    signal,
    redirect: "error",
    cache: "no-store",
    headers: { ...panelHeaders(), "content-type": "application/json", "Idempotency-Key": permit.ticket },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await errorOf(res, "Could not create the secret");
  syncServerClock(res.headers.get("date"));
  const data = await res.json();
  // También una respuesta 2xx truncada o ajena deja la creación sin confirmar.
  if (
    data?.id !== permit.id ||
    data.maxViews !== body.maxViews ||
    !Number.isSafeInteger(data.expiresAt) ||
    data.expiresAt <= permit.retryUntil
  ) {
    throw new Error("Invalid creation response");
  }
  return data;
}

export type Interrupted = "lost" | "lastLost" | "error";

export type Fetched =
  | { kind: "ok"; data: SecretPayload }
  | { kind: "burned" | "expired" | "missing" | "limited" | Interrupted };

function complete(data: SecretPayload | null, id: string): data is SecretPayload {
  return data !== null && data.id === id &&
    typeof data.ciphertext === "string" && !!data.ciphertext &&
    typeof data.iv === "string" && !!data.iv &&
    Number.isSafeInteger(data.expiresAt) && data.expiresAt > 0 && data.expiresAt <= 8.64e15 &&
    Number.isInteger(data.maxViews) && data.maxViews >= 1 && data.maxViews <= 10 &&
    Number.isInteger(data.viewCount) && data.viewCount > 0 && data.viewCount <= data.maxViews &&
    data.burned === (data.viewCount === data.maxViews);
}

// Una pulsación, una operación no idempotente. No reintentar ni recurrir al
// GET antiguo: el servidor puede haber descontado ya la última lectura.
export async function fetchSecret(
  id: string,
  signal: AbortSignal,
  onCounted?: (failure: "lastLost" | "lost") => void,
): Promise<Fetched> {
  const res = await fetch(`/api/secrets/${encodeURIComponent(id)}/reveal`, {
    method: "POST",
    signal,
    mode: "same-origin",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
    cache: "no-store",
    headers: { accept: "application/json", "X-SecretDrop-Reveal": generateReadAttempt() },
  });
  const read = res.headers.get("X-SecretDrop-Read");
  // Una cabecera de un intermediario (por ejemplo, un 502) no confirma nada.
  // Avisar antes de leer el cuerpo, que podría cortarse o quedar suspendido.
  const counted = read === "counted" && (res.status === 200 || res.status === 409);
  const failure = res.headers.get("X-SecretDrop-Last") === "1" ? "lastLost" : "lost";
  if (counted) onCounted?.(failure);
  if (res.status === 409 && counted) return { kind: failure };
  if (res.status === 429 && read === "not-counted") return { kind: "limited" };
  if (res.status === 200) {
    const data = await res.json().catch(() => null);
    if (complete(data, id)) return { kind: "ok", data };
    return { kind: counted ? failure : "error" };
  }
  if (res.status === 404 || res.status === 410) {
    const err = await errorOf(res, "");
    if (res.status === 404 && err.message === "Secret not found") return { kind: "missing" };
    if (res.status === 410 && err.message === "Secret expired") return { kind: "expired" };
    if (res.status === 410 && err.message === "Secret already burned") return { kind: "burned" };
  }
  return { kind: "error" };
}

export async function signOut(): Promise<string> {
  const res = await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
  const next = res ? (await res.json().catch(() => ({}))).next : null;
  return typeof next === "string" && next ? next : "/";
}
