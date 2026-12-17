import { useCallback, useEffect, useState } from "react";
import { Retention } from "../components/retention";
import { useCopy } from "../hooks/use-copy";
import { useI18n } from "../lib/i18n";
import { fetchSecret, type SecretPayload } from "../lib/api";
import { decryptSecret } from "../lib/crypto";
import { routeParams } from "../lib/navigation";
import { LockArt } from "../ui/lock-art";
import { Icon, type IconName } from "../ui/icons";

type State =
  | { kind: "loading" }
  | { kind: "decrypted"; data: SecretPayload; plaintext: string }
  | { kind: "burned" }
  | { kind: "expired" }
  | { kind: "missing" }
  | { kind: "nokey" }
  | { kind: "corrupt" }
  | { kind: "error" };

/**
 * Quien recibe el enlace. Pedir el criptograma consume una vista, así que
 * sólo se pide con la clave en mano: abrir un enlace incompleto no gasta nada.
 */
export function Viewer({ hosted }: { hosted: boolean }) {
  const { id } = routeParams();
  const [state, setState] = useState<State>({ kind: "loading" });

  const run = useCallback(
    async (key: string) => {
      if (!id) {
        setState({ kind: "missing" });
        return;
      }
      let fetched;
      try {
        fetched = await fetchSecret(id);
      } catch {
        setState({ kind: "error" });
        return;
      }
      if (fetched.kind !== "ok") {
        setState(fetched.kind === "error" ? { kind: "error" } : { kind: fetched.kind });
        return;
      }
      try {
        const plaintext = await decryptSecret(fetched.data.ciphertext, fetched.data.iv, key);
        setState({ kind: "decrypted", data: fetched.data, plaintext });
      } catch {
        setState({ kind: "corrupt" });
      }
    },
    [id],
  );

  useEffect(() => {
    // Desde una macrotarea: la clave se lee del fragmento, que sólo existe en
    // el navegador, y la primera pintura no espera a la petición.
    const kickoff = setTimeout(() => {
      const key = window.location.hash.slice(1);
      if (!key) setState({ kind: "nokey" });
      else void run(key);
    }, 0);
    return () => clearTimeout(kickoff);
  }, [run]);

  return (
    <main className="container viewer">
      <Screen state={state} />
      <Retention hosted={hosted} viewer />
    </main>
  );
}

const symbols = {
  loading: "refresh", burned: "flame", expired: "clock", missing: "link",
  nokey: "key", corrupt: "alert", error: "alert",
} as const satisfies Record<Exclude<State["kind"], "decrypted">, IconName>;

function Screen({ state }: { state: State }) {
  const { t } = useI18n();
  if (state.kind === "decrypted") return <Decrypted data={state.data} plaintext={state.plaintext} />;
  const kind = state.kind;
  return (
    <section className="panel ending" role="status">
      <span className="glyph"><Icon name={symbols[kind]} size={28} className={kind === "loading" ? "spin" : ""} /></span>
      <h1>{t(kind)}</h1>
      {kind !== "loading" && <>
        <p>{t(`${kind}Desc`)}</p>
        <a href="/" className="btn"><Icon name="home" />{t("home")}</a>
      </>}
    </section>
  );
}

function Decrypted({ data, plaintext }: { data: SecretPayload; plaintext: string }) {
  const { t, date } = useI18n();
  const { state, copy } = useCopy();
  const [hidden, setHidden] = useState(false);
  return (
    <section className="panel decrypted">
      <LockArt open />
      <h1 aria-live="polite">{t("decrypted")}</h1>
      <div className="facts">
        <span><Icon name="eye" />{t("reads")} <b>{data.viewCount} / {data.maxViews}</b></span>
        {!data.burned && <span><Icon name="clock" />{t("expires")} <b>{date(data.expiresAt)}</b></span>}
      </div>
      <div className="message">
        <pre dir="auto" translate="no" tabIndex={0}>{hidden ? "••••••••••••" : plaintext}</pre>
        <button type="button" className="quiet" onClick={() => setHidden(h => !h)}>
          <Icon name={hidden ? "eye" : "eyeOff"} size={16} />{t(hidden ? "show" : "hide")}
        </button>
      </div>
      <p className="summary"><Icon name={data.burned ? "flame" : "alert"} />{t(data.burned ? "last" : "again")}</p>
      {state === "failed" && <p className="danger" role="alert">{t("select")}</p>}
      <div className="actions">
        <button type="button" aria-live="polite" className="btn primary" onClick={() => void copy(plaintext)}>
          <Icon name={state === "copied" ? "check" : "copy"} />{t(state === "copied" ? "copied" : "copy")}
        </button>
        <a href="/" className="btn">{t("home")}</a>
      </div>
    </section>
  );
}
