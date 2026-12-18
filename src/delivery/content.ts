import { validAlias } from "../dashboard/aliases";

export const kinds = ["password", "credentials", "code", "message"] as const;
export type Kind = (typeof kinds)[number];
export interface Content {
  kind: Kind;
  value: string;
  user: string;
  site: string;
}
export const maxBytes = (256 * 1024 * 3) / 4 - 16; // Go limits the base64 ciphertext to 256 KiB, including the GCM tag.
export const empty = (kind: Kind): Content => ({ kind, value: "", user: "", site: "" });
export function initialDrafts() {
  return {
    password: empty("password"),
    credentials: empty("credentials"),
    code: empty("code"),
    message: empty("message"),
  };
}

// This version tag is *inside* the authenticated plaintext. Old readers still
// display all values as text. Ordinary messages retain their exact wire format.
const prefix = "\u001eSecretDrop/1/";
const encoder = new TextEncoder();
export function encodeContent({ kind, value, site, user }: Content) {
  if (kind === "message" && !value.startsWith(prefix)) return value;
  return prefix + kind + "\n" + (kind === "credentials" ? site + "\n" + user + "\n" : "") + value;
}

export function byteSize(content: Content) {
  return encoder.encode(encodeContent(content)).length;
}

export function complete({ kind, user, site, value }: Content) {
  if (!value.trim()) return false;
  if (kind === "password" || kind === "credentials") {
    if (/[\r\n]/.test(value)) return false;
    if (kind === "credentials" && (!user.trim() || /[\r\n]/.test(user + site))) return false;
  }
  return true;
}

export function decodeContent(text: string): Content {
  const fallback = { ...empty("message"), value: text };
  if (!text.startsWith(prefix)) return fallback;
  const line = text.indexOf("\n");
  if (line < 0) return fallback;
  const name = text.slice(prefix.length, line);
  const kind = kinds.find((k) => k === name);
  if (!kind) return fallback;
  const payload = text.slice(line + 1);
  const content = empty(kind);
  if (kind === "credentials") {
    const fields = payload.split("\n", 4);
    if (fields.length !== 3) return fallback;
    [content.site, content.user, content.value] = fields;
  } else content.value = payload;
  // An unknown or malformed record must remain readable and copyable as-is.
  if (kind === "message" && !content.value.startsWith(prefix)) return fallback;
  return complete(content) ? content : fallback;
}

export function dirty(content: Content) {
  return Boolean(content.value || content.site || content.user);
}
export function safeLabel(alias: string, drafts: ReturnType<typeof initialDrafts>) {
  const label = alias.trim();
  return (
    !label ||
    (validAlias(label) &&
      Object.values(drafts).every((draft) => {
        if (!validAlias(label, draft.value)) return false;
        if (draft.kind !== "credentials") return true;
        return label !== draft.user.trim() && label !== draft.site.trim();
      }))
  );
}
