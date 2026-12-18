import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { serverNow } from "../lib/time";
import type { Message } from "../lib/messages";
import type { ShareableSecret } from "../components/share-result";
import {
  ApiError,
  createSecret,
  requestTicket,
  type CreationTicket,
  type EncryptedRequest,
} from "../lib/api";
import { encryptSecret, generateKey } from "../lib/crypto";
import { active as isActive } from "./links";
import {
  initialDrafts,
  encodeContent,
  complete,
  dirty,
  safeLabel,
  byteSize,
  maxBytes,
  type Content,
  type Kind,
} from "../delivery/content";
import type { useLinks } from "./use-links";
type Attempt = { key: string; body: EncryptedRequest; permit: CreationTicket };

const errors: Partial<Record<number, Message>> = {
  401: "session",
  413: "limit",
  429: "rate",
  507: "full",
};

// Una creación sólo conserva el borrador y la clave mientras el usuario
// trabaja en este diálogo. El listado del panel nunca recibe el enlace.
export function useCreator(links: ReturnType<typeof useLinks>, onCreated: (id: string) => void) {
  const [alias, setAlias] = useState("");
  const [drafts, setDrafts] = useState(initialDrafts);
  const [kind, select] = useState<Kind>("message");
  const draft = drafts[kind];
  const [ttl, setTtl] = useState(24);
  const [views, setViews] = useState(1);
  const [encrypting, setEncrypting] = useState(false);
  const [error, setError] = useState<Message | null>(null);
  const [result, setResult] = useState<ShareableSecret | "inactive" | null>(null);
  const onInactive = useCallback(() => setResult("inactive"), []);

  const { records, lost } = links;
  useEffect(() => {
    if (!records) return;
    setResult((current) =>
      current &&
      current !== "inactive" &&
      !records.some((s) => s.id === current.id && isActive(s, serverNow()))
        ? "inactive"
        : current,
    );
  }, [records]);
  // Sólo la pestaña que inició el envío puede reconstruir el enlace. Nunca
  // persistir el borrador, la clave o el permiso en el historial o en disco.
  const active = useRef<AbortController | null>(null);
  const pending = useRef<Attempt | null>(null);
  const [retryUntil, setRetryUntil] = useState<number | null>(null);

  const forgetAttempt = useCallback(() => {
    pending.current = null;
    setRetryUntil(null);
  }, []);

  useEffect(() => {
    if (!retryUntil || encrypting) return;
    const expire = () => {
      if (active.current || pending.current?.permit.retryUntil !== retryUntil) return;
      forgetAttempt();
      setError("retryEnded");
    };
    const resume = () => {
      if (serverNow() >= retryUntil) expire();
    };
    const timer = window.setTimeout(expire, Math.max(0, retryUntil - serverNow()));
    document.addEventListener("visibilitychange", resume);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      window.clearTimeout(timer);
    };
  }, [retryUntil, encrypting, forgetAttempt]);

  useEffect(() => {
    function discard() {
      active.current?.abort();
      active.current = null;
      flushSync(() => {
        forgetAttempt();
        setEncrypting(false);
        setDrafts(initialDrafts());
        select("message");
        setAlias("");
        setError(null);
        setResult(null);
      });
    }
    window.addEventListener("pagehide", discard);
    return () => {
      window.removeEventListener("pagehide", discard);
      active.current?.abort();
      active.current = null;
      pending.current = null;
    };
  }, [forgetAttempt]);

  async function createOne() {
    if (
      !complete(draft) ||
      byteSize(draft) > maxBytes ||
      !safeLabel(alias, drafts) ||
      active.current ||
      result ||
      error === "retryEnded"
    )
      return;
    let attempt = pending.current;
    if (attempt && serverNow() >= attempt.permit.retryUntil) {
      forgetAttempt();
      setError("retryEnded");
      return;
    }
    const request = new AbortController();
    active.current = request;
    const timeout = window.setTimeout(() => request.abort(), 20_000);
    setEncrypting(true);
    setError(null);
    try {
      if (!attempt) {
        const key = generateKey();
        const encrypted = await encryptSecret(encodeContent(draft), key);
        const permit = await requestTicket(request.signal);
        if (active.current !== request) return;
        attempt = { key, permit, body: { ...encrypted, ttlHours: ttl, maxViews: views } };
      }
      // Ante una respuesta perdida se repite esta misma escritura. La clave
      // no forma parte del cuerpo, ni del permiso, ni de la URL de la API.
      const created = await createSecret(attempt.body, attempt.permit, request.signal);
      if (active.current !== request) return;
      forgetAttempt();
      setResult({
        id: created.id,
        url: `${window.location.origin}/v/${created.id}#${attempt.key}`,
        expiresAt: created.expiresAt,
        maxViews: created.maxViews,
      });
      setDrafts(initialDrafts());
      select("message");
      links.created(created.id, alias.trim());
      setAlias("");
      onCreated(created.id);
    } catch (err) {
      if (active.current !== request) return;
      const status = err instanceof ApiError ? err.status : 0;
      if (status === 401) {
        links.expireSession();
        return;
      }
      if (attempt && (serverNow() >= attempt.permit.retryUntil || [403, 409, 410].includes(status))) {
        forgetAttempt();
        setError("retryEnded");
      } else if (attempt && (pending.current || ![400, 401, 413].includes(status))) {
        pending.current = attempt;
        setRetryUntil(attempt.permit.retryUntil);
        setError(errors[status] ?? "uncertain");
        // El servidor pudo confirmar la escritura antes de perder la respuesta.
        // Actualizar el listado sin esperar al sondeo ni pedir el criptograma.
        void links.refresh(true);
      } else {
        setError(errors[status] ?? "createFailed");
      }
    } finally {
      window.clearTimeout(timeout);
      if (active.current === request) {
        active.current = null;
        setEncrypting(false);
      }
    }
  }

  function editDraft() {
    if (active.current) return;
    forgetAttempt();
    setError(null);
    requestAnimationFrame(() => document.getElementById("secret")?.focus());
  }

  const clear = useCallback(() => {
    active.current?.abort();
    active.current = null;
    forgetAttempt();
    setEncrypting(false);
    setError(null);
    setDrafts(initialDrafts());
    select("message");
    setAlias("");
    setResult(null);
    setViews(1);
    setTtl(24);
  }, [forgetAttempt]);
  useEffect(() => {
    if (lost) clear();
  }, [lost, clear]);
  return {
    result,
    clear,
    encrypting,
    retryUntil,
    onInactive,
    dirty: !result && (Object.values(drafts).some(dirty) || !!alias || retryUntil !== null),
    props: {
      alias,
      onAlias: setAlias,
      draft,
      invalidLabel: !safeLabel(alias, drafts),
      ttl,
      views,
      encrypting,
      error,
      retryUntil,
      onEdit: editDraft,
      onChange: (next: Content) => {
        if (active.current || pending.current || error === "retryEnded" || next.kind !== kind) return;
        setDrafts((prev) => ({ ...prev, [kind]: next }));
        setError(null);
      },
      onKind: (next: Kind) => {
        if (active.current || pending.current || error === "retryEnded") return;
        select(next);
        setError(null);
      },
      onTtl: setTtl,
      onViews: setViews,
      onSubmit: () => void createOne(),
    },
  };
}
