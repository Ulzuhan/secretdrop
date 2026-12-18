import { useRef, useState } from "react";
import { Glyph } from "../components/vault";
import { useI18n } from "../lib/i18n";
import { LockArt } from "../ui/lock-art";
import { Icon } from "../ui/icons";
import { validAlias } from "./aliases";
import type { Locale } from "./copy";
import { active, type Item } from "./links";

type DialogProps = { ui: Locale; dismiss: () => void };
type LabelProps = {
  ui: Locale;
  value: string;
  onChange: (val: string) => void;
  focus?: boolean;
  disabled?: boolean;
  invalid: boolean;
};

export function AliasField({ ui, value, onChange, focus, disabled, invalid }: LabelProps) {
  const { t } = ui;
  return (
    <div className="alias-field">
      <label htmlFor="alias-field">
        {t.alias}
        <small>{t.optional}</small>
      </label>
      <input
        id="alias-field"
        type="text"
        autoComplete="off"
        spellCheck={false}
        autoCorrect="off"
        disabled={disabled}
        data-focus={focus ? "" : undefined}
        dir="auto"
        aria-describedby="alias-note"
        aria-invalid={invalid}
        maxLength={48}
        placeholder={t.aliasPlaceholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <p className="aliasHelp" id="alias-note" role={invalid ? "alert" : undefined}>
        {invalid ? t.aliasInvalid : t.aliasHelp}
      </p>
    </div>
  );
}

export function EditAlias({
  ui,
  item,
  dismiss,
  save,
}: { item: Item; save: (val: string) => void } & DialogProps) {
  const [value, setValue] = useState(item.alias);
  const { t } = ui;
  const invalid = !validAlias(value);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!invalid) save(value.trim());
      }}
    >
      <div className="flowInner">
        <AliasField ui={ui} value={value} onChange={setValue} invalid={invalid} focus />
      </div>
      <div className="flowActions">
        <button type="button" className="button outline" onClick={dismiss}>
          {t.cancel}
        </button>
        <button className="button primary" data-action="save" type="submit" disabled={invalid}>
          <Icon name="check" size={17} />
          {t.save}
        </button>
      </div>
    </form>
  );
}

export function ConfirmRevocation({
  ui,
  item,
  now,
  dismiss,
  busy,
  waiting,
  revoke,
}: DialogProps & {
  item: Item;
  now: number;
  busy: boolean;
  waiting: boolean;
  revoke: () => Promise<"rate" | "error" | undefined>;
}) {
  const { t } = ui;
  const { t: common } = useI18n();
  const [error, setError] = useState<"rate" | "error">();
  const lock = useRef(false);
  const live = active(item, now);
  const confirm = async () => {
    if (lock.current || waiting || !live) return;
    lock.current = true;
    setError(undefined);
    try {
      setError(await revoke());
    } finally {
      lock.current = false;
    }
  };
  return (
    <>
      <div className="flowInner warning">
        <div className="targetLine">
          <Glyph item={item} />
          <span>
            <strong dir="auto">{ui.title(item)}</strong>
            <code>ID · {item.id}</code>
          </span>
        </div>
        <p>{live ? t.revokeBody : t.unavailable}</p>
        {live && (
          <p className="warningLine">
            <Icon name="info" size={16} />
            {item.viewCount ? t.copiedWarning : t.unused}
          </p>
        )}
        {error && live && (
          <p className="danger" role="alert">
            {error === "rate" ? common("rate") : t.revokeError}
          </p>
        )}
      </div>
      <div className="flowActions">
        <button className="button outline" type="button" data-focus="" disabled={busy} onClick={dismiss}>
          {live ? t.cancel : t.back}
        </button>
        {live && (
          <button
            className="button destructive"
            data-action="confirm"
            type="button"
            disabled={waiting}
            onClick={() => void confirm()}
          >
            <Icon name={busy ? "refresh" : "unlink"} className={busy ? "spin" : ""} size={17} />
            {busy ? t.revoking : t.revoke}
          </button>
        )}
      </div>
    </>
  );
}

// Esta pantalla describe el estado que encontrará el destinatario. No
// reconstruye la URL original ni toca el endpoint que consume lecturas.
export function Preview({ ui, item, now, dismiss }: DialogProps & { item?: Item; now: number }) {
  const { t } = ui;
  const live = item && active(item, now);
  return (
    <div className={"receiver" + (live ? "" : " gone")}>
      <div className="crest">
        <LockArt />
      </div>
      <div className="receiverInner">
        {live && (
          <p className="safe">
            <Icon name="shield" size={17} />
            {t.noRead}
          </p>
        )}
        <h3>{live ? t.sealed : t.unavailable}</h3>
        <p>{live ? t.previewBody : t.unavailableBody}</p>
        <button type="button" data-action="return" className="button outline" onClick={dismiss}>
          {t.closeView}
        </button>
      </div>
    </div>
  );
}

export function Discard({ ui, retry, dismiss, confirm }: DialogProps & { retry: boolean; confirm: () => void }) {
  const { t } = ui;
  return (
    <>
      <div className="flowInner">
        <p>{retry ? t.discardRetry : t.discardBody}</p>
      </div>
      <div className="flowActions">
        <button type="button" className="button outline" data-focus="" onClick={dismiss}>
          {t.cancel}
        </button>
        <button type="button" className="button destructive" data-action="discard" onClick={confirm}>
          {t.discard}
        </button>
      </div>
    </>
  );
}
