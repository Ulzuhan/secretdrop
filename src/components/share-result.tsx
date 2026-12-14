import { useEffect, useRef } from "react";
import { useCopy } from "../hooks/use-copy";
import { useI18n } from "../lib/i18n";
import { Icon } from "../ui/icons";
import { LockArt } from "../ui/lock-art";

export interface ShareableSecret {
  id: string;
  url: string;
  expiresAt: number;
  maxViews: number;
}

export function ShareResult({ secret, onReset }: { secret: ShareableSecret; onReset: () => void }) {
  const { t, date } = useI18n();
  const { state, copy } = useCopy();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);

  return (
    <section className="panel result">
      <LockArt />
      <div className="result-content">
        <h2 ref={heading} tabIndex={-1}><Icon name="check" size={24} />{t("ready")}</h2>
        <p>{t("save")}</p>
        <div className="copy-row">
          <input aria-label={t("link")} readOnly value={secret.url} autoComplete="off" spellCheck={false}
            onFocus={e => e.currentTarget.select()} onClick={e => e.currentTarget.select()} />
          <button type="button" className="btn primary" onClick={() => void copy(secret.url)}>
            <Icon name={state === "copied" ? "check" : "copy"} />
            <span aria-live="polite">{t(state === "copied" ? "copied" : "copyLink")}</span>
          </button>
        </div>
        {state === "failed" && <p className="danger" role="alert">{t("manual")}</p>}
        <div className="facts">
          <span><Icon name="eye" />{t("maxReads")} <b>{secret.maxViews}</b></span>
          <span><Icon name="clock" />{t("expires")} <b>{date(secret.expiresAt)}</b></span>
        </div>
        <button type="button" className="btn" onClick={onReset}>
          <Icon name="plus" />{t("new")}
        </button>
      </div>
    </section>
  );
}
