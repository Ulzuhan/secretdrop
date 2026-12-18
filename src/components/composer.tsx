import { useMemo, useRef } from "react";
import { useI18n } from "../lib/i18n";
import type { Message } from "../lib/messages";
import { Icon } from "../ui/icons";
import { AliasField } from "../dashboard/actions";
import type { Locale } from "../dashboard/copy";
import { validAlias } from "../dashboard/aliases";
import { Segmented } from "../ui/segmented";

// 256 KiB de base64 en Go, menos los 16 bytes de la etiqueta de AES-GCM.
export const MAX_BYTES = 256 * 1024 * 3 / 4 - 16;
const encoder = new TextEncoder();
const viewOptions = [1, 2, 3, 5, 10].map(value => ({ value, label: String(value) }));

export function Composer({
  secret, ttl, views, encrypting, error, retryUntil, onEdit, onSecret, onTtl, onViews, onSubmit, ui, alias, onAlias,
}: {
  ui: Locale;
  alias: string;
  onAlias: (value:string) => void;
  secret: string;
  ttl: number;
  views: number;
  encrypting: boolean;
  error: Message | null;
  retryUntil: number | null;
  onEdit: () => void;
  onSecret: (value: string) => void;
  onTtl: (value: number) => void;
  onViews: (value: number) => void;
  onSubmit: () => void;
}) {
  const { t, duration, lang } = useI18n();
  const field = useRef<HTMLTextAreaElement>(null);
  const bytes = useMemo(() => encoder.encode(secret).length, [secret]);
  const over = bytes > MAX_BYTES;
  const retry = retryUntil !== null;
  const ended = error === "retryEnded";
  const locked = encrypting || retry || ended;
  const invalid = !validAlias(alias, secret);
  const disabled = encrypting || ended || over || invalid || !secret.trim();
  const action = retry ? (encrypting ? "recovering" : "retryCreate") : (encrypting ? "encrypting" : "submit");
  const reads = views === 1 ? t("first") : t("many", { n: views });
  const ttlOptions = [1, 6, 24, 72, 168].map(value => ({ value, label: duration(value) }));
  const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";

  return (
    <form className="compose" onSubmit={event => {
      event.preventDefault();
      if (!disabled) onSubmit();
    }}>
      <section className="editor">
        <div className="editor-label">
          <label htmlFor="secret">{t("secret")}</label>
          <span className="security"><Icon name="shield" size={16} />{t("local")}</span>
        </div>
        <div className="field">
          <textarea
            ref={field} id="secret" dir="auto" value={secret} placeholder={t("placeholder")}
            autoCorrect="off" autoComplete="off" autoCapitalize="off" spellCheck={false}
            readOnly={locked} aria-invalid={over} aria-describedby="size"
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
        <AliasField ui={ui} value={alias} onChange={onAlias} disabled={locked} invalid={invalid} />
      </section>

      <section className="settings" aria-labelledby="settings-title">
        <h2 className="sr" id="settings-title">{t("options")}</h2>
        <fieldset disabled={locked}>
          <span id="ttl-label"><Icon name="clock" size={17} />{t("ttl")}</span>
          <Segmented labelledBy="ttl-label" value={ttl} options={ttlOptions} onChange={onTtl} />
          <span id="reads-label"><Icon name="eye" size={17} />{t("maxReads")}</span>
          <Segmented labelledBy="reads-label" value={views} options={viewOptions} onChange={onViews} />
        </fieldset>
        <p className="summary" aria-live="polite">
          <Icon name="flame" />{t("summary", { reads, time: duration(ttl) })}
        </p>
        {(retry || ended) && <div className="recovery" role="alert" id="retry-hint">
          <Icon name={ended ? "clock" : "alert"} size={18} />
          <div>
            {error && <strong>{t(error)}</strong>}
            {retry && <p>{t("retryHint", {
              time: new Intl.DateTimeFormat(lang, { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(retryUntil),
            })}</p>}
          </div>
        </div>}
        {!ended && <button className="btn primary" data-action="save" type="submit" disabled={disabled}
          aria-describedby={retry ? "retry-hint" : undefined} aria-keyshortcuts="Control+Enter Meta+Enter">
          <Icon name={encrypting || retry ? "refresh" : "lock"} className={encrypting ? "spin" : ""} />
          {t(action)}
        </button>}
        {(retry || ended) && <button type="button" className="btn edit-draft" disabled={encrypting} onClick={onEdit}>
          {t("editDraft")}
        </button>}
        {error && !retry && !ended && <p role="alert" className="danger">{t(error)}</p>}
      </section>
    </form>
  );
}
