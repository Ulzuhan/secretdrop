/** Tiempo de presentación y formatos para humanos. El servidor decide el acceso. */

import { translate, type Locale } from "./messages";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// La fecha HTTP tiene precisión de segundos. Corregir desfases del reloj del
// dispositivo sin introducir saltos de un segundo en relojes sincronizados.
let clockOffset = 0;
export function syncServerClock(date: string | number | null, now = Date.now()) {
  // El panel ya incluye el instante exacto del servidor en milisegundos.
  const exact = typeof date === "number";
  const offset = (exact ? date : Date.parse(date ?? "")) - now;
  if (Number.isFinite(offset)) clockOffset = exact || Math.abs(offset) > 2_000 ? offset : 0;
}

export function serverNow() {
  return Date.now() + clockOffset;
}

/** Cuánto queda hasta `until`: «3d 2h», «5h 12m», «8m», «under a minute», «expired». */
export function formatRemaining(until: number, now = Date.now(), lang: Locale = "en"): string {
  const diff = until - now;
  if (diff <= 0) return lang === "en" ? "expired" : translate(lang, "elapsed");
  if (diff < MIN) return lang === "en" ? "under a minute" : "< 1 min";
  const space = lang === "en" ? "" : " ";
  const d = space + translate(lang, "day");
  const h = space + translate(lang, "hour");
  const m = lang === "en" ? "m" : space + "min";
  const days = Math.floor(diff / DAY);
  const hours = Math.floor((diff % DAY) / HOUR);
  const mins = Math.floor((diff % HOUR) / MIN);
  if (days > 0) return hours > 0 ? `${days}${d} ${hours}${h}` : `${days}${d}`;
  if (hours > 0) return mins > 0 ? `${hours}${h} ${mins}${m}` : `${hours}${h}`;
  return `${mins}${m}`;
}

/** Cuánto hace de `then`: «just now», «4m ago», «3h ago», «2d ago». */
export function timeAgo(then: number, now = Date.now()): string {
  const diff = Math.max(0, now - then);
  if (diff < MIN) return "just now";
  if (diff < HOUR) return `${Math.floor(diff / MIN)}m ago`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)}h ago`;
  return `${Math.floor(diff / DAY)}d ago`;
}

/** Fracción [0, 1] del plazo consumida entre `from` y `until`. */
export function elapsedFraction(from: number, until: number, now = Date.now()): number {
  const total = until - from;
  if (total <= 0) return 1;
  return Math.min(1, Math.max(0, (now - from) / total));
}

/** «1 hour», «6 hours», «3 days», «7 days». */
export function describeHours(hours: number): string {
  if (hours % 24 === 0 && hours >= 24) {
    const days = hours / 24;
    return days === 1 ? "1 day" : `${days} days`;
  }
  return hours === 1 ? "1 hour" : `${hours} hours`;
}

/** «one view», «3 views». */
export function describeViews(views: number): string {
  return views === 1 ? "the first view" : `${views} views`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return n === 1 ? one : many;
}
