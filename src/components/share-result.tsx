import { useEffect, useRef } from "react";
import { useCopy } from "../hooks/use-copy";
import { serverNow } from "../lib/time";
import { useI18n } from "../lib/i18n";
import { Icon } from "../ui/icons";
import { LockArt } from "../ui/lock-art";
import type { Locale } from "../dashboard/copy";

export interface ShareableSecret {
  id: string;
  url: string;
  expiresAt: number;
  maxViews: number;
}

export function ShareResult({ secret, onReset, onInactive, ui, onDone }: {
  ui: Locale;
  onDone: () => void;
  secret: ShareableSecret | "inactive";
  onReset: () => void;
  onInactive: () => void;
}) {
  const { t, date } = useI18n();
  const { state, copy } = useCopy();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const expiresAt = secret === "inactive" ? null : secret.expiresAt;
  useEffect(() => {
    if (expiresAt === null) return;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      clearTimeout(timer);
      const left = expiresAt - serverNow();
      if (left <= 0) onInactive();
      else timer = setTimeout(check, left);
    };
    timer = setTimeout(check, Math.max(0, expiresAt - serverNow()));
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", check);
    };
  }, [expiresAt, onInactive]);

  if (secret === "inactive") {
    return (
      <section className="result">
        <LockArt />
        <div className="result-content" role="status">
          <h2><Icon name="clock" size={24} />{t("inactive")}</h2>
          <p>{t("inactiveDesc")}</p>
          <button className="btn" type="button" onClick={onReset}>
            <Icon name="plus" />{t("new")}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="result">
      <LockArt />
      <div className="result-content">
        <h2 ref={heading} tabIndex={-1}><Icon name="check" size={24} />{t("ready")}</h2>
        <p>{t("save")}</p>
        <div className="copy-row">
          <input aria-label={t("link")} readOnly value={secret.url} autoComplete="off" spellCheck={false}
            onFocus={e => e.currentTarget.select()} onClick={e => e.currentTarget.select()} />
          <button type="button" className="btn primary" onClick={() => {
            if (serverNow() >= secret.expiresAt) onInactive();
            else void copy(secret.url);
          }}>
            <Icon name={state === "copied" ? "check" : "copy"} />
            <span aria-live="polite">{t(state === "copied" ? "copied" : "copyLink")}</span>
          </button>
        </div>
        {state === "failed" && <p className="danger" role="alert">{t("manual")}</p>}
        <div className="facts">
          <span><Icon name="eye" />{t("maxReads")} <b>{secret.maxViews}</b></span>
          <span><Icon name="clock" />{t("expires")} <b>{date(secret.expiresAt)}</b></span>
        </div>
        <div className="result-actions">
          <button type="button" className="btn" onClick={onReset}><Icon name="plus" />{t("new")}</button>
          <button type="button" className="btn" data-action="open-link" onClick={() => {
            if (serverNow() >= secret.expiresAt) onInactive();
            else window.open(secret.url, "_blank", "noopener,noreferrer");
          }}><Icon name="external" size={16} />{ui.t.openLink}</button>
          <button type="button" className="btn primary" data-action="done" onClick={onDone}>{ui.t.done}</button>
        </div>
      </div>
    </section>
  );
}
