import { describe, it, expect } from "vitest";
import {
  complete,
  kinds,
  initialDrafts,
  dirty,
  encodeContent,
  byteSize,
  decodeContent,
  empty,
  maxBytes,
  safeLabel,
} from "./content";
import { deliveryText, strings } from "./copy";
import { generateKey, generatePassword, encryptSecret, decryptSecret } from "../lib/crypto";

describe("typed, browser-only secret content", () => {
  const typed = {
    credentials: {
      ...empty("credentials"),
      value: "  Demo_🍒_123!  ",
      user: "Ada_🗝@example.test",
      site: "studio.example.test",
    },
    code: { ...empty("code"), value: "function x() {\n\treturn '<i>🍀</i>';\n}\n" },
    message: { ...empty("message"), value: "España · Français · Deutsch\n\nTexto con espacios \n" },
    password: { ...empty("password"), value: " Demo#<ficticio> $%🇫🇷 " },
  };
  it.each(kinds)("round trips %s through the existing crypto pair", async (k) => {
    const value = typed[k];
    const key = generateKey();
    const { iv, ciphertext } = await encryptSecret(encodeContent(value), key);
    const text = await decryptSecret(ciphertext, iv, key);
    expect(decodeContent(text)).toEqual(value);
    expect(text).toContain(value.value);
    expect(complete(value)).toBe(true);
    expect(text).not.toContain("alias");
  });
  it("does not infer a password, program or account from arbitrary old content", () => {
    for (const raw of [
      "",
      "pass@word",
      "const x = true",
      "a\nb\nc",
      "\n\n",
      "\u001eSecretDrop/2/code\nhi",
      "\u001eSecretDrop/1/credentials\nsite\nuser",
      "\u001eSecretDrop/1/password\nfirst\nsecond",
      "\u001eSecretDrop/1/message\nhi",
      '{"kind":"password","value":"x"}',
      '<a href="https://example.test">text</a>',
    ]) {
      expect(decodeContent(raw)).toEqual({ ...empty("message"), value: raw });
    }
    expect(encodeContent(typed.message)).toEqual(typed.message.value);
  });
  it("quotes a literal that begins with the format marker instead of relabelling it", () => {
    const original = { ...empty("message"), value: encodeContent(typed.credentials) };
    expect(decodeContent(encodeContent(original))).toEqual(original);
  });
  it("preserves an optional site and rejects ambiguous single-line fields", () => {
    const noSite = { ...typed.credentials, site: "" };
    expect(decodeContent(encodeContent(noSite))).toEqual(noSite);
    for (const change of [
      { value: "  \t" },
      { user: "\t " },
      { site: "a\nb" },
      { user: "a\rb" },
      { value: "a\nb" },
    ])
      expect(complete({ ...typed.credentials, ...change })).toBe(false);
    expect(complete({ ...typed.password, value: "first\nsecond" })).toBe(false);
  });
  it("retains the entire legacy capacity and counts UTF-8 plus framing for each format", async () => {
    const large = { ...empty("message"), value: "🔒".repeat(maxBytes / 4) };
    expect(byteSize(large)).toBe(196592);
    const test = { ...typed.code, value: "" };
    const fitted = { ...test, value: "a".repeat(maxBytes - byteSize(test)) };
    expect(byteSize(fitted)).toBe(maxBytes);
    expect(byteSize({ ...fitted, value: fitted.value + "á" })).toBe(maxBytes + 2);
    const encrypted = await encryptSecret(encodeContent(fitted), generateKey());
    expect(encrypted.ciphertext).toHaveLength(256 * 1024);
  });
  it("ignores fields outside the chosen format", () => {
    const changed = { ...typed.password, site: "PRIVATE", user: "HIDDEN" };
    expect(decodeContent(encodeContent(changed))).toEqual(typed.password);
    expect(initialDrafts().message).not.toBe(initialDrafts().message);
    expect(Object.values(initialDrafts()).some(dirty)).toBe(false);
    expect(dirty({ ...empty("credentials"), site: "example.test" })).toBe(true);
  });
  it("never reuses a secret or one of the other drafts as a label", () => {
    for (const s of [
      typed.credentials.user,
      typed.credentials.value.trim(),
      typed.credentials.site,
      typed.password.value,
      typed.code.value,
      "X".repeat(43),
    ]) {
      expect(safeLabel(s, typed)).toBe(false);
    }
    expect(safeLabel("Hotel", typed)).toBe(true);
    expect(safeLabel("", typed)).toBe(true);
  });
  it("draws unique password samples independently from encryption keys", () => {
    const values = Array.from({ length: 100 }, generatePassword);
    expect(new Set(values).size).toBe(100);
    for (const v of values) expect(v).toMatch(/^[a-zA-Z0-9_-]{24}$/);
  });
  it("has an explicit translation for every delivery label, with no missing or unresolved strings", () => {
    for (const lang of ["en", "es", "de", "fr"] as const) {
      const d = deliveryText(lang);
      expect(Object.keys(d)).toEqual(Object.keys(strings));
      for (const value of Object.values(d)) expect(value.trim()).toMatch(/^[^{}]+$/);
    }
  });
});
