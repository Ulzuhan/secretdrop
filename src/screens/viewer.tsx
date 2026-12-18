import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Retention } from "../components/retention";
import { Reading, type ReadInfo } from "../delivery/reading";
import { decodeContent, type Content } from "../delivery/content";
import { useI18n } from "../lib/i18n";
import { fetchSecret } from "../lib/api";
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
  | { kind: "error" };

function initial(): State {
  if (!routeParams().id) return { kind: "missing" };
  if (!location.hash && history.state?.secretClosed === true) return { kind: "closed" };
  return { kind: validKey(location.hash.slice(1)) ? "sealed" : "nokey" };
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
    if (pending.current || state.kind !== "sealed") return;
    const { id } = routeParams();
    const key = location.hash.slice(1);
    if (!id || !validKey(key)) {
      setState(initial());
      return;
    }
    // La entrada de historial sólo recuerda que el visor se cerró. La URL se
    // limpia antes del GET, también si se navega durante la entrega.
    try {
      history.replaceState({ secretClosed: true }, "", location.pathname + location.search);
    } catch {
      setState({ kind: "error" });
      return;
    }
    const request = new AbortController();
    pending.current = request;
    setState({ kind: "loading" });
    try {
      const fetched = await fetchSecret(id, request.signal);
      if (request.signal.aborted) return;
      if (fetched.kind !== "ok") {
        setState({ kind: fetched.kind });
        return;
      }
      const { ciphertext, iv, expiresAt, maxViews, viewCount, burned } = fetched.data;
      try {
        const plaintext = await decryptSecret(ciphertext, iv, key);
        if (!request.signal.aborted) {
          setState({
            kind: "decrypted",
            data: { expiresAt, maxViews, viewCount, burned },
            content: decodeContent(plaintext),
          });
        }
      } catch {
        if (!request.signal.aborted) setState({ kind: "corrupt" });
      }
    } catch {
      if (!request.signal.aborted) setState({ kind: "error" });
    } finally {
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
        <Screen state={state} />
      )}
      <Retention hosted={hosted} viewer />
    </main>
  );
}

function Sealed({ onReveal }: { onReveal: () => void }) {
  const { t } = useI18n();
  return (
    <section className="panel sealed">
      <LockArt />
      <span className="security">
        <Icon name="shield" size={16} />
        {t("unread")}
      </span>
      <h1>{t("sealed")}</h1>
      <p id="read-warning">{t("sealedDesc")}</p>
      <button type="button" className="btn primary" aria-describedby="read-warning" onClick={onReveal}>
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
  error: "alert",
} as const satisfies Record<Exclude<State["kind"], "decrypted" | "sealed">, IconName>;

function Screen({ state }: { state: Exclude<State, { kind: "sealed" | "decrypted" }> }) {
  const { t } = useI18n();
  const kind = state.kind;
  return (
    <section className="panel ending" role="status">
      <span className="glyph">
        <Icon name={symbols[kind]} size={28} className={kind === "loading" ? "spin" : ""} />
      </span>
      <h1>{t(kind)}</h1>
      {kind !== "loading" && (
        <>
          <p>{t(`${kind}Desc`)}</p>
          <a href="/" className="btn">
            <Icon name="home" />
            {t("home")}
          </a>
        </>
      )}
    </section>
  );
}
