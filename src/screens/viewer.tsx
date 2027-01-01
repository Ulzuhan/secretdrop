import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { Retention } from "../components/retention";
import { Reading, type ReadInfo } from "../delivery/reading";
import { decodeContent, type Content } from "../delivery/content";
import { useI18n } from "../lib/i18n";
import { fetchSecret, type Interrupted } from "../lib/api";
import { copyText } from "../lib/clipboard";
import { decryptSecret, validKey } from "../lib/crypto";
import { routeParams } from "../lib/navigation";
import { LockArt } from "../ui/lock-art";
import { Icon, type IconName } from "../ui/icons";

type State =
  | { kind: "sealed" }
  | { kind: "closed" }
  | { kind: "loading" }
  | { kind: "decrypted"; data: ReadInfo; content: Content }
  | { kind: "burned" }
  | { kind: "expired" }
  | { kind: "missing" }
  | { kind: "nokey" }
  | { kind: "corrupt" }
  | { kind: "limited" }
  | { kind: "blocked" }
  | { kind: "lost" }
  | { kind: "lastLost" }
  | { kind: "error" };

const online = () => navigator.onLine !== false;

function watchNetwork(update: () => void) {
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  return () => {
    window.removeEventListener("online", update);
    window.removeEventListener("offline", update);
  };
}

function initial(): State {
  if (!routeParams().id) return { kind: "missing" };
  if (!location.hash && history.state?.secretClosed === true) {
    const delivery = history.state.delivery;
    if (delivery === "lost" || delivery === "lastLost" || delivery === "error") {
      return { kind: delivery };
    }
    return { kind: "closed" };
  }
  return { kind: validKey(location.hash.slice(1)) ? "sealed" : "nokey" };
}

// Sólo se conserva un aviso en esta entrada de historial. No incluye la clave,
// el mensaje, el intento, el identificador ni el número de lecturas.
function markClosed(delivery?: Interrupted) {
  const marker = delivery ? { secretClosed: true, delivery } : { secretClosed: true };
  history.replaceState(marker, "", location.pathname + location.search);
}

export function Viewer({ hosted }: { hosted: boolean }) {
  const [state, setState] = useState<State>(initial);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => {
    function discard() {
      pending.current?.abort();
      pending.current = null;
      // Quitar el texto antes de que el navegador congele el documento.
      // Cuando una entrada cambia de fragmento, tampoco se reutiliza su petición.
      flushSync(() => setState(initial()));
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) discard();
    }
    window.addEventListener("pagehide", discard);
    window.addEventListener("pageshow", restore);
    window.addEventListener("hashchange", discard);
    window.addEventListener("popstate", discard);
    return () => {
      window.removeEventListener("pagehide", discard);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("hashchange", discard);
      window.removeEventListener("popstate", discard);
      pending.current?.abort();
    };
  }, []);

  async function reveal() {
    if (pending.current || state.kind !== "sealed" || !online()) return;
    const { id } = routeParams();
    const key = location.hash.slice(1);
    if (!id || !validKey(key)) {
      setState(initial());
      return;
    }
    // Si la pestaña se cierra en plena petición, se desconoce si se contó.
    try {
      markClosed("error");
    } catch {
      setState({ kind: "blocked" });
      return;
    }
    const request = new AbortController();
    pending.current = request;
    setState({ kind: "loading" });
    let interrupted: Interrupted = "error";
    function remember(delivery?: Interrupted) {
      if (pending.current !== request) return;
      try {
        markClosed(delivery);
      } catch {
        // La clave ya se retiró. Si se bloquea el historial, conservar el aviso prudente.
      }
    }
    // Los temporizadores de una pestaña móvil pueden congelarse en segundo plano.
    const deadline = Date.now() + 20_000;
    const timeout = window.setTimeout(() => request.abort(), 20_000);
    const resume = () => {
      if (!document.hidden && Date.now() >= deadline) request.abort();
    };
    document.addEventListener("visibilitychange", resume);
    try {
      const fetched = await fetchSecret(id, request.signal, (failure) => {
        interrupted = failure;
        remember(failure);
      });
      window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange", resume);
      if (pending.current !== request) return;
      if (fetched.kind !== "ok") {
        if (fetched.kind !== "lost" && fetched.kind !== "lastLost" && fetched.kind !== "error") remember();
        setState({ kind: fetched.kind });
        return;
      }
      if (request.signal.aborted || Date.now() >= deadline) {
        const kind = fetched.data.burned ? "lastLost" : "lost";
        remember(kind);
        setState({ kind });
        return;
      }
      const { ciphertext, iv, expiresAt, maxViews, viewCount, burned } = fetched.data;
      try {
        const plaintext = await decryptSecret(ciphertext, iv, key);
        if (pending.current === request) {
          remember();
          setState({
            kind: "decrypted",
            data: { expiresAt, maxViews, viewCount, burned },
            content: decodeContent(plaintext),
          });
        }
      } catch {
        if (pending.current === request) {
          remember();
          setState({ kind: "corrupt" });
        }
      }
    } catch {
      if (pending.current === request) setState({ kind: interrupted });
    } finally {
      document.removeEventListener("visibilitychange", resume);
      window.clearTimeout(timeout);
      if (pending.current === request) pending.current = null;
    }
  }

  return (
    <main className="container viewer sd-scope">
      {state.kind === "sealed" ? (
        <Sealed onReveal={() => void reveal()} />
      ) : state.kind === "decrypted" ? (
        <section className="panel decrypted">
          <Reading info={state.data} content={state.content} finish={() => setState({ kind: "closed" })} />
        </section>
      ) : (
        <Screen key={state.kind} state={state} />
      )}
      <Retention hosted={hosted} viewer />
    </main>
  );
}

function Sealed({ onReveal }: { onReveal: () => void }) {
  const { t } = useI18n();
  const connected = useSyncExternalStore(watchNetwork, online);
  return (
    <section className="panel sealed">
      <LockArt />
      <span className="security">
        <Icon name="shield" size={16} />
        {t("unread")}
      </span>
      <h1>{t("sealed")}</h1>
      <p id="read-warning">{t("sealedDesc")}</p>
      <div role="status" id="read-network">
        {!connected && <p className="offline-notice"><Icon name="wifi" size={19} />{t("offline")}</p>}
      </div>
      <button type="button" className="btn primary" disabled={!connected}
        aria-describedby={connected ? "read-warning" : "read-warning read-network"} onClick={onReveal}>
        <Icon name="unlock" />
        {t("reveal")}
      </button>
    </section>
  );
}

const symbols = {
  closed: "lock",
  loading: "refresh",
  burned: "lock",
  expired: "lock",
  missing: "lock",
  nokey: "key",
  corrupt: "alert",
  limited: "timer",
  blocked: "key",
  lost: "alert",
  lastLost: "lock",
  error: "wifi",
} as const satisfies Record<Exclude<State["kind"], "decrypted" | "sealed">, IconName>;

function RequestLink() {
  const { t } = useI18n();
  const [result, setResult] = useState<"idle" | "ok" | "manual">("idle");
  const message = t("requestText");
  return (
    <div className="request-link">
      <p>{message}</p>
      <button type="button" className="btn primary" onClick={async () => {
        setResult(await copyText(message) ? "ok" : "manual");
      }}>
        <Icon name={result === "ok" ? "check" : "copy"} size={18} />
        <span role="status">{t(result === "ok" ? "requestCopied" : "copyRequest")}</span>
      </button>
      {result === "manual" && <p role="status">{t("select")}</p>}
    </div>
  );
}

function Screen({ state }: { state: Exclude<State, { kind: "sealed" | "decrypted" }> }) {
  const { t, lang } = useI18n();
  const kind = state.kind;
  const heading = useRef<HTMLHeadingElement>(null);
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    heading.current?.focus();
    if (kind !== "loading") return;
    const delay = window.setTimeout(() => setWaiting(true), 3000);
    return () => window.clearTimeout(delay);
  }, [kind]);
  return (
    <section className="panel ending">
      <span className="glyph">
        <Icon name={symbols[kind]} size={28} className={kind === "loading" ? "spin" : ""} />
      </span>
      <h1 tabIndex={-1} ref={heading} aria-describedby="read-result">{t(kind)}</h1>
      {kind === "loading" ? (
        <p id="read-result" role="status">{waiting ? t("awaitingDelivery") : ""}</p>
      ) : (
        <>
          <p id="read-result">{t(`${kind}Desc`)}</p>
          {kind === "lastLost" && <RequestLink key={lang} />}
          <a href="/" className="btn">
            <Icon name="home" />
            {t("home")}
          </a>
        </>
      )}
    </section>
  );
}
