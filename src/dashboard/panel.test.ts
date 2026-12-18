import { afterEach, describe, expect, it, vi } from "vitest";
import { readSummary, type SecretSummary } from "../lib/api";
import { aliasKey, keepLabels, loadLabels, saveLabels, validAlias } from "./aliases";
import { translate } from "./copy";
import {
  active,
  decorate,
  filterLinks,
  hour,
  mergeRecords,
  pageOf,
  pageSize,
  status,
  stillListed,
} from "./links";

const now = 1_800_000_000_000;
const first: SecretSummary = {
  id: "abcdefghijk_",
  state: "unopened",
  createdAt: now - hour,
  expiresAt: now + hour,
  maxViews: 3,
  viewCount: 0,
};
const opened: SecretSummary = {
  ...first,
  id: "987654321zyx",
  createdAt: now - 2 * hour,
  expiresAt: now + 100,
  state: "opened",
  viewCount: 1,
};
const revoked: SecretSummary = {
  ...opened,
  id: "123456789abc",
  createdAt: now - 3 * hour,
  state: "revoked",
  closedAt: now - 500,
};
const keep = 7 * 24 * hour;
afterEach(() => vi.unstubAllGlobals());

describe("Resumen para la cuenta", () => {
  it("admite únicamente metadatos del enlace", () => {
    const extra = { ...revoked, ciphertext: "no", iv: "no", owner: "no", alias: "no", email: "no", ticket: "no" };
    expect(readSummary(extra)).toEqual(revoked);
  });
  it.each([
    { id: "../no" },
    { maxViews: 0 },
    { maxViews: 11 },
    { expiresAt: now - hour },
    { viewCount: -1 },
    { viewCount: 4 },
    { state: "opened" },
    { state: "revoked" },
    { viewCount: 1 },
    { createdAt: Infinity },
  ])("rechaza datos ambiguos %o", (change) => {
    expect(() => readSummary({ ...first, ...change } as SecretSummary)).toThrow();
  });
  it("cierra al alcanzar el milisegundo exacto y respeta los estados terminales", () => {
    expect(active(opened, opened.expiresAt - 1)).toBe(true);
    expect(status(opened, opened.expiresAt)).toBe("expired");
    expect(status(revoked, now + hour)).toBe("revoked");
    expect(status({ ...revoked, state: "spent", viewCount: 3 }, now + hour)).toBe("spent");
    expect(stillListed(revoked, revoked.closedAt! + keep - 1)).toBe(true);
    expect(stillListed(revoked, revoked.closedAt! + keep)).toBe(false);
  });
  it("sólo conserva en memoria una caducidad ya alcanzada y respeta al servidor", () => {
    expect(mergeRecords([opened, first, revoked], [], now)).toEqual([]);
    const previous = mergeRecords([opened, first, revoked], [], opened.expiresAt);
    expect(previous).toEqual([{ ...opened, closedAt: opened.expiresAt, state: "expired" }]);
    const confirmed = { ...revoked, id: opened.id };
    expect(mergeRecords(previous, [confirmed], now + hour)).toEqual([confirmed]);
    expect(mergeRecords(previous, [], opened.expiresAt + keep)).toEqual([]);
  });
  it("muestra la página de la selección y busca en toda la cuenta", () => {
    const items = Array.from({ length: 1000 }, (_, i) =>
      decorate({ ...first, id: String(i).padStart(12, "0") }, "Acceso " + i),
    );
    const last = pageOf(items, items[999].id);
    expect(last.rows).toHaveLength(pageSize);
    expect(last.rows.at(-1)).toBe(last.chosen);
    expect(last.offset).toBe(items.length - pageSize);
    const matches = filterLinks(items, "Acceso 999", "all", "sortNew", now);
    expect(pageOf(matches, items[0].id)).toEqual({ rows: [items[999]], chosen: items[999], offset: 0 });
    expect(pageOf([], items[0].id).rows).toEqual([]);
  });
  it("filtra por alias o ID y ordena sin modificar la lista de origen", () => {
    const items = [decorate(first, "Diseño gráfico"), decorate(revoked), decorate(opened, "API")];
    const ids = (list: typeof items) => list.map((s) => s.id);
    expect(ids(filterLinks(items, " diseno ", "all", "sortNew", now))).toEqual([first.id]);
    expect(ids(filterLinks(items, "#321ZYX", "active", "sortNew", now))).toEqual([opened.id]);
    expect(ids(filterLinks(items, "", "all", "sortSoon", now))).toEqual([opened.id, first.id, revoked.id]);
    expect(ids(filterLinks(items, "", "ended", "sortOld", opened.expiresAt))).toEqual([revoked.id, opened.id]);
    expect(ids(items)).toEqual([first.id, revoked.id, opened.id]);
  });
});
describe("Alias locales", () => {
  it("evita claves, URL pegadas incluso truncadas y copias del mensaje", () => {
    for (const value of [
      "mensaje",
      "  mensaje ",
      "https://example.test/v/abc",
      "/v/123",
      "x".repeat(43),
      "a\u202eb",
      "a\u0000b",
      "á".repeat(49),
    ]) {
      expect(validAlias(value, "mensaje")).toBe(false);
    }
    expect(validAlias("")).toBe(true);
    expect(validAlias("Servidor · pruebas")).toBe(true);
  });
  it("recarga etiquetas válidas y retira las de registros ausentes", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => store.get(k),
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
    saveLabels({ [first.id]: "Acceso", [opened.id]: "Diseño", otro: "inválido", [revoked.id]: "x".repeat(43) });
    expect(loadLabels()).toEqual({ [first.id]: "Acceso", [opened.id]: "Diseño" });
    expect(keepLabels(loadLabels(), [opened])).toEqual({ [opened.id]: "Diseño" });
    saveLabels({});
    expect(store.has(aliasKey)).toBe(false);
    store.set(aliasKey, "{");
    expect(loadLabels()).toEqual({});
  });
  it("admite navegadores sin almacenamiento", () => {
    vi.stubGlobal("sessionStorage", null);
    expect(loadLabels()).toEqual({});
    expect(() => saveLabels({ [first.id]: "Acceso" })).not.toThrow();
  });
});
it("cada idioma tiene textos y fechas propios para los cinco estados", () => {
  const names = new Set<string>();
  for (const lang of ["es", "en", "fr", "de"] as const) {
    const ui = translate(lang);
    expect(Object.values(ui.t).every((s) => typeof s === "string" && s.trim())).toBe(true);
    expect(new Set([ui.t.opened, ui.t.unopened, ui.t.expired, ui.t.spent, ui.t.revoked]).size).toBe(5);
    expect(ui.date(now, now)).toContain(ui.t.today);
    expect(ui.date(now, now, true)).not.toContain(ui.t.today);
    expect(ui.remaining(hour)).toContain(ui.t.hours);
    names.add(ui.t.title);
  }
  expect(names.size).toBe(4);
});
