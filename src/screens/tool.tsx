import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "../lib/i18n";
import type { Message } from "../lib/messages";
import { Retention } from "../components/retention";
import { Composer } from "../components/composer";
import { ShareResult, type ShareableSecret } from "../components/share-result";
import { Vault } from "../components/vault";
import { ApiError, createSecret, listSecrets, type SecretSummary } from "../lib/api";
import { encryptSecret, generateKey } from "../lib/crypto";
import { Icon } from "../ui/icons";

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

  const createOne = useCallback(async () => {
    if (!secret.trim() || encrypting) return;
    setEncrypting(true);
    setError(null);
    try {
      // 1. Una clave de 256 bits, sólo en este navegador.
      const key = generateKey();
      // 2. AES-256-GCM aquí mismo.
      const { ciphertext, iv } = await encryptSecret(secret, key);
      // 3. Al servidor van criptograma e IV. La clave, jamás.
      const created = await createSecret({ ciphertext, iv, ttlHours: ttl, maxViews: views });
      // 4. El enlace: la clave viaja en el fragmento, que el navegador no envía.
      setResult({
        id: created.id,
        url: `${window.location.origin}/v/${created.id}#${key}`,
        expiresAt: created.expiresAt,
        maxViews: created.maxViews,
      });
      setSecret("");
      void vault.refresh(true);
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      setError(errors[status] ?? "createFailed");
    } finally {
      setEncrypting(false);
    }
  }, [secret, ttl, views, encrypting, vault]);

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
          onSecret={value => { setSecret(value); setError(null); }} onTtl={setTtl} onViews={setViews}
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
