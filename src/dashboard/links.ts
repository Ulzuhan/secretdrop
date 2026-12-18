import type { SecretSummary, LinkState } from "../lib/api";
import type { IconName } from "../ui/icons";

export type Group = "all" | "active" | "ended";
export const orders = ["sortNew", "sortSoon", "sortOld"] as const;
export type Order = (typeof orders)[number];
export type Item = SecretSummary & { alias: string; icon: IconName };
export const hour = 3_600_000;
export const retentionMs = 7 * 24 * hour;

export function normalize(s: string) {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
}
export function status(s: SecretSummary, now: number): LinkState {
  if (s.state === "revoked" || s.state === "spent") return s.state;
  if (s.expiresAt <= now) return "expired";
  return s.state;
}
export function active(s: SecretSummary, now: number) {
  const kind = status(s, now);
  return kind === "unopened" || kind === "opened";
}
export function stillListed(s: SecretSummary, now: number) {
  return endDate(s) + retentionMs > now;
}
export function endDate(s: SecretSummary) {
  return s.closedAt ?? s.expiresAt;
}
// Conservar sólo en memoria lo que el usuario vio caducar en esta página.
// La ausencia de un registro, por sí sola, nunca se interpreta como caducidad.
export function mergeRecords(previous: readonly SecretSummary[], items: SecretSummary[], now: number) {
  const received = new Set(items.map((s) => s.id));
  const expired: SecretSummary[] = [];
  for (const s of previous) {
    if (
      !received.has(s.id) &&
      s.expiresAt <= now &&
      status(s, now) === "expired" &&
      s.expiresAt + retentionMs > now
    )
      expired.push({ ...s, state: "expired", closedAt: s.expiresAt });
  }
  return [...items, ...expired];
}

export function filterLinks(items: Item[], query: string, group: Group, order: Order, now: number) {
  const q = normalize(query).replace(/^#|^\/v\//, "");
  return items
    .filter(
      (s) =>
        (group === "all" || (group === "active") === active(s, now)) &&
        (!q || normalize(s.alias).includes(q) || s.id.toLowerCase().includes(q)),
    )
    .sort((a, b) => {
      if (order === "sortSoon") {
        const av = active(a, now),
          bv = active(b, now);
        if (av !== bv) return av ? -1 : 1;
        if (av && a.expiresAt !== b.expiresAt) return a.expiresAt - b.expiresAt;
      }
      return (
        (order === "sortOld" ? a.createdAt - b.createdAt : b.createdAt - a.createdAt) || a.id.localeCompare(b.id)
      );
    });
}

// La selección determina la página aunque cambie el orden al actualizar.
// Los filtros y la búsqueda se aplican siempre a la lista completa.
export const pageSize = 20;
export function pageOf(items: Item[], selected: string) {
  const index = Math.max(
    0,
    items.findIndex((s) => s.id === selected),
  );
  const offset = Math.floor(index / pageSize) * pageSize;
  return { rows: items.slice(offset, offset + pageSize), chosen: items[index], offset };
}

// Los iconos dependen únicamente de la etiqueta que se ve en esta pestaña.
const byAlias: [RegExp, IconName][] = [
  [/wi[-‑ ]?fi|wlan/, "wifi"],
  [/server|servidor|serveur|ssh/, "terminal"],
  [/database|datos|donnees|datenbank/, "database"],
  [/api|token/, "code"],
  [/panel|portal|espace/, "window"],
  [/vpn|web|domain/, "globe"],
  [/design|diseno|maquette|document/, "document"],
];
export function decorate(s: SecretSummary, alias = ""): Item {
  const label = normalize(alias);
  return { ...s, alias, icon: byAlias.find(([r]) => r.test(label))?.[1] ?? "key" };
}
