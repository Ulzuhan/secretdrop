import { useMemo, useRef } from "react";
import { useI18n } from "../lib/i18n";
import type { Message } from "../lib/messages";
import { Icon } from "../ui/icons";
import { LockArt } from "../ui/lock-art";
import { Segmented } from "../ui/segmented";

// 256 KiB de base64 en Go, menos los 16 bytes de la etiqueta de AES-GCM.
export const MAX_BYTES = 256 * 1024 * 3 / 4 - 16;
const encoder = new TextEncoder();
const viewOptions = [1, 2, 3, 5, 10].map(value => ({ value, label: String(value) }));

export function Composer({
  secret, ttl, views, encrypting, error, onSecret, onTtl, onViews, onSubmit,
}: {
  secret: string;
  ttl: number;
  views: number;
  encrypting: boolean;
  error: Message | null;
  onSecret: (value: string) => void;
  onTtl: (value: number) => void;
  onViews: (value: number) => void;
  onSubmit: () => void;
}) {
  const { t, duration, lang } = useI18n();
  const field = useRef<HTMLTextAreaElement>(null);
  const bytes = useMemo(() => encoder.encode(secret).length, [secret]);
  const over = bytes > MAX_BYTES;
  const disabled = encrypting || over || !secret.trim();
  const reads = views === 1 ? t("first") : t("many", { n: views });
  const ttlOptions = [1, 6, 24, 72, 168].map(value => ({ value, label: duration(value) }));
  const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";

  return (
    <form className="compose" onSubmit={event => {
      event.preventDefault();
      if (!disabled) onSubmit();
    }}>
      <section className="panel editor">
        <LockArt />
        <div className="editor-label">
          <label htmlFor="secret">{t("secret")}</label>
          <span className="security"><Icon name="shield" size={16} />{t("local")}</span>
        </div>
        <div className="field">
          <textarea
            ref={field} id="secret" dir="auto" value={secret} placeholder={t("placeholder")}
            autoCorrect="off" autoComplete="off" autoCapitalize="off" spellCheck={false}
            readOnly={encrypting} aria-invalid={over} aria-describedby="size"
            onChange={e => onSecret(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (!disabled && !e.repeat) onSubmit();
              }
            }}
          />
          <div className="counter">
            <span id="size" className={over ? "danger" : ""}>
              {bytes.toLocaleString(lang)} / {MAX_BYTES.toLocaleString(lang)} B
            </span>
            {secret && <button className="quiet" type="button" disabled={encrypting}
              onClick={() => { onSecret(""); field.current?.focus(); }}>
              <Icon name="x" size={14} />{t("clear")}
            </button>}
            {!secret && <span className="keys" aria-hidden="true"><kbd>{shortcut}</kbd><kbd>↵</kbd></span>}
          </div>
        </div>
        {over && <p role="alert" className="danger">{t("limit")}</p>}
      </section>

      <section className="panel settings" aria-labelledby="settings-title">
        <h2 id="settings-title"><Icon name="sliders" size={21} />{t("options")}</h2>
        <fieldset disabled={encrypting}>
          <span id="ttl-label"><Icon name="clock" size={17} />{t("ttl")}</span>
          <Segmented labelledBy="ttl-label" value={ttl} options={ttlOptions} onChange={onTtl} />
          <span id="reads-label"><Icon name="eye" size={17} />{t("maxReads")}</span>
          <Segmented labelledBy="reads-label" value={views} options={viewOptions} onChange={onViews} />
        </fieldset>
        <p className="summary" aria-live="polite">
          <Icon name="flame" />{t("summary", { reads, time: duration(ttl) })}
        </p>
        <button className="btn primary" type="submit" disabled={disabled} aria-keyshortcuts="Control+Enter Meta+Enter">
          <Icon name={encrypting ? "refresh" : "lock"} className={encrypting ? "spin" : ""} />
          {t(encrypting ? "encrypting" : "submit")}
        </button>
        {error && <p role="alert" className="danger">{t(error)}</p>}
      </section>
    </form>
  );
}
