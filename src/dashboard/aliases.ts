import type { SecretSummary } from "../lib/api";

// Sólo etiquetas explícitas de esta pestaña. No almacenar el borrador, la
// clave, el enlace, el permiso de creación ni la respuesta del servidor.
export const aliasKey = "sd-panel-labels-v1";
export type Labels = Record<string, string>;

export function validAlias(text: string, secret?: string) {
  const value = text.trim();
  return (
    !value ||
    (value.length <= 48 &&
      !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(value) &&
      !/(?:https?:\/\/|\/v\/|[\w-]{43})/i.test(value) &&
      value !== secret?.trim())
  );
}

export function loadLabels(): Labels {
  try {
    const entries = JSON.parse(sessionStorage.getItem(aliasKey) ?? "{}");
    return Object.fromEntries(
      Object.entries(entries).filter(
        (pair): pair is [string, string] =>
          /^[\w-]{12}$/.test(pair[0]) && typeof pair[1] === "string" && !!pair[1] && validAlias(pair[1]),
      ),
    );
  } catch {
    return {};
  }
}
export function saveLabels(labels: Labels) {
  try {
    if (Object.keys(labels).length) sessionStorage.setItem(aliasKey, JSON.stringify(labels));
    else sessionStorage.removeItem(aliasKey);
  } catch {
    /* Si el almacenamiento está bloqueado, la etiqueta vive en memoria. */
  }
}
export function keepLabels(labels: Labels, records: SecretSummary[]) {
  const seen = new Set(records.map((s) => s.id));
  return Object.fromEntries(Object.entries(labels).filter(([id]) => seen.has(id)));
}
