import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { serverNow } from "../lib/time";
import { useI18n } from "../lib/i18n";
import type { Message } from "../lib/messages";
import { Retention } from "../components/retention";
import { Composer } from "../components/composer";
import { ShareResult, type ShareableSecret } from "../components/share-result";
import { Vault } from "../components/vault";
import {
  ApiError, createSecret, listSecrets, requestTicket, type CreationTicket, type EncryptedRequest, type SecretSummary,
} from "../lib/api";
import { encryptSecret, generateKey } from "../lib/crypto";
import { Icon } from "../ui/icons";

type Attempt = { key: string; body: EncryptedRequest; permit: CreationTicket };

const errors: Partial<Record<number, Message>> = {
  401: "session", 413: "limit", 429: "rate", 507: "full",
};

/**
 * La herramienta: crear un secreto y ver los que siguen vivos. Todo el
 * cifrado ocurre aquí, en `createOne`, antes de que salga una sola petición.
 */
export function Tool({ hosted }: { hosted: boolean }) {
  const { t } = useI18n();
  const [secret, setSecret] = useState("");
  const [ttl, setTtl] = useState(24);
  const [views, setViews] = useState(1);
  const [encrypting, setEncrypting] = useState(false);
  const [error, setError] = useState<Message | null>(null);
  const [result, setResult] = useState<ShareableSecret | "inactive" | null>(null);
  const onInactive = useCallback(() => setResult("inactive"), []);
  // Una lista posterior a la creación puede confirmar que ya se usó la
  // última lectura. Soltar también la URL completa que estaba en memoria.
  const reconcile = useCallback((live: SecretSummary[]) => {
    setResult(current => current && current !== "inactive" && !live.some(s => s.id === current.id)
      ? "inactive" : current);
  }, []);
  const vault = useVault(reconcile);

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
        setSecret("");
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
    if (!secret.trim() || active.current || result || error === "retryEnded") return;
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
        const encrypted = await encryptSecret(secret, key);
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
      setSecret("");
      void vault.refresh(true);
    } catch (err) {
      if (active.current !== request) return;
      const status = err instanceof ApiError ? err.status : 0;
      if (attempt && (serverNow() >= attempt.permit.retryUntil || [403, 409, 410].includes(status))) {
        forgetAttempt();
        setError("retryEnded");
      } else if (attempt && (pending.current || ![400, 401, 413].includes(status))) {
        pending.current = attempt;
        setRetryUntil(attempt.permit.retryUntil);
        setError(errors[status] ?? "uncertain");
        // El servidor pudo confirmar la escritura antes de perder la respuesta.
        // Actualizar el listado sin esperar al sondeo ni pedir el criptograma.
        void vault.refresh(true);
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

  const reset = () => {
    requestAnimationFrame(() => document.getElementById("secret")?.focus());
    setResult(null);
    setError(null);
    setSecret("");
  };

  return (
    <main className="container workspace">
      <div className="workspace-head">
        <div>
          <h1>{t("tool")}</h1>
          <p>{t("subtitle")}</p>
        </div>
        <span className="cipher"><Icon name="lock" size={16} />AES-256-GCM</span>
      </div>

      {result ? (
        <ShareResult secret={result} onReset={reset} onInactive={onInactive} />
      ) : (
        <Composer
          secret={secret} ttl={ttl} views={views} encrypting={encrypting} error={error}
          retryUntil={retryUntil} onEdit={editDraft}
          onSecret={value => { forgetAttempt(); setSecret(value); setError(null); }} onTtl={setTtl} onViews={setViews}
          onSubmit={() => void createOne()}
        />
      )}

      <Retention hosted={hosted} />
      <Vault items={vault.items} error={vault.error} refreshing={vault.refreshing} onRefresh={() => void vault.refresh()} />
    </main>
  );
}

/** El listado, con sondeo cada diez segundos mientras la pestaña se ve. */
function useVault(reconcile: (items: SecretSummary[]) => void) {
  const [items, setItems] = useState<SecretSummary[] | null>(null);
  const [error, setError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Un sondeo anterior no debe reemplazar la lista tras una creación.
  const version = useRef(0);
  const refresh = useCallback(async (silent = false) => {
    const current = ++version.current;
    if (!silent) setRefreshing(true);
    try {
      const next = await listSecrets();
      if (current !== version.current) return;
      reconcile(next);
      setItems(next);
      setError(false);
    } catch {
      // Se conserva la última lista buena; el siguiente sondeo lo reintenta.
      if (current === version.current) setError(true);
    } finally {
      if (current === version.current) setRefreshing(false);
    }
  }, [reconcile]);

  useEffect(() => {
    const kickoff = setTimeout(() => void refresh(true), 0);
    const poll = setInterval(() => {
      if (document.visibilityState === "visible") void refresh(true);
    }, 10_000);
    const resume = () => {
      if (document.visibilityState === "visible") void refresh(true);
    };
    document.addEventListener("visibilitychange", resume);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      clearTimeout(kickoff);
      clearInterval(poll);
    };
  }, [refresh]);

  return { items, error, refreshing, refresh };
}
