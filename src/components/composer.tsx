import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useHideOnLeave } from "../hooks/use-hide-on-leave";
import { useI18n } from "../lib/i18n";
import { generatePassword } from "../lib/crypto";
import type { Message } from "../lib/messages";
import { Icon } from "../ui/icons";
import { Segmented } from "../ui/segmented";
import { AliasField } from "../dashboard/actions";
import type { Locale } from "../dashboard/copy";
import { deliveryText } from "../delivery/copy";
import { complete, kinds, maxBytes, byteSize, type Content, type Kind } from "../delivery/content";
import { Mini } from "../delivery/controls";
import { PreviewSeal } from "../delivery/preview";
import { Reading, kindIcons } from "../delivery/reading";
import { TextEditor } from "../delivery/text";

const viewOptions = [1, 2, 3, 5, 10].map((value) => ({ value, label: String(value) }));

interface Props {
  ui: Locale;
  alias: string;
  onAlias: (value: string) => void;
  invalidLabel: boolean;
  draft: Content;
  ttl: number;
  views: number;
  encrypting: boolean;
  error: Message | null;
  retryUntil: number | null;
  onEdit: () => void;
  onChange: (value: Content) => void;
  onKind: (kind: Kind) => void;
  onTtl: (value: number) => void;
  onViews: (value: number) => void;
  onSubmit: () => void;
}

function PasswordFields({
  draft,
  locked,
  update,
}: {
  draft: Content;
  locked: boolean;
  update: (patch: Partial<Content>) => void;
}) {
  const { lang } = useI18n();
  const d = deliveryText(lang);
  const [visible, toggle] = useState(false);
  const [generated, markGenerated] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!draft.value) toggle(false);
  }, [draft.value]);
  useHideOnLeave(() => toggle(false));
  function generate() {
    if (locked || (draft.value && !generated)) return;
    markGenerated(true);
    update({ value: generatePassword() });
    toggle(true);
    field.current?.focus();
  }
  return (
    <>
      {draft.kind === "credentials" && (
        <div className="sd-identifiers">
          {(["site", "user"] as const).map((key) => (
            <label key={key} className="sd-field">
              <span>{d[key]}</span>
              <span className="sd-input">
                <input
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  dir="auto"
                  data-field={key}
                  placeholder={key === "site" ? d.serviceHint : d.userHint}
                  value={draft[key]}
                  readOnly={locked}
                  onChange={(e) => update({ [key]: e.target.value })}
                />
              </span>
            </label>
          ))}
        </div>
      )}
      <div className="sd-field">
        <div className="sd-label-row">
          <label htmlFor="secret">{d.password}</label>
          {(!draft.value || generated) && (
            <button
              className="quiet"
              type="button"
              data-action="generate"
              disabled={locked}
              onClick={generate}
            >
              <Icon name="sparkle" size={15} />
              {draft.value ? d.again : d.generate}
            </button>
          )}
        </div>
        <div className="sd-input sd-pass">
          <input
            ref={field}
            id="secret"
            type={visible ? "text" : "password"}
            data-field="pass"
            autoComplete="new-password"
            aria-describedby="size"
            translate="no"
            autoCapitalize="off"
            spellCheck={false}
            autoCorrect="off"
            dir="ltr"
            placeholder={d.enterPassword}
            value={draft.value}
            readOnly={locked}
            onChange={(e) => {
              markGenerated(false);
              update({ value: e.target.value });
            }}
          />
          <Mini
            action="show-pass"
            label={(visible ? d.hide : d.show) + " · " + d.password}
            icon={visible ? "eyeOff" : "eye"}
            onClick={() => toggle(!visible)}
          />
        </div>
      </div>
    </>
  );
}

export function Composer({
  draft,
  onChange,
  onKind,
  ttl,
  views,
  encrypting,
  error,
  retryUntil,
  onEdit,
  onTtl,
  onViews,
  onSubmit,
  ui,
  alias,
  onAlias,
  invalidLabel,
}: Props) {
  const { t, lang, duration } = useI18n();
  const d = deliveryText(lang);
  const [open, configure] = useState(false);
  const [preview, display] = useState(false);
  const [receive, side] = useState(false);
  const { kind } = draft;
  const bytes = useMemo(() => byteSize(draft), [draft]);
  const over = bytes > maxBytes;
  const retry = retryUntil !== null;
  const ended = error === "retryEnded";
  const locked = encrypting || retry || ended;
  const ready = !over && complete(draft);
  const disabled = encrypting || ended || !ready || invalidLabel;
  const action = retry ? (encrypting ? "recovering" : "retryCreate") : encrypting ? "encrypting" : "submit";
  const ttlOptions = [1, 6, 24, 72, 168].map((value) => ({ value, label: duration(value) }));
  const count = views === 1 ? d.one : t("many", { n: views });
  const code = kind === "code",
    text = code || kind === "message";
  function update(patch: Partial<Content>) {
    display(false);
    onChange({ ...draft, ...patch });
  }
  function select(next: Kind) {
    if (!locked) {
      display(false);
      onKind(next);
    }
  }
  function keys(e: KeyboardEvent<HTMLButtonElement>) {
    if (locked || !["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const i =
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? kinds.length - 1
          : (kinds.indexOf(kind) + (e.key === "ArrowLeft" ? -1 : 1) + kinds.length) % kinds.length;
    select(kinds[i]);
    e.currentTarget.parentElement!.querySelectorAll("button")[i]?.focus();
  }
  function submit() {
    if (disabled) return;
    display(false);
    side(false);
    onSubmit();
  }
  return (
    <div className="sd-scope sd-compose" data-side={receive ? "reader" : "sender"}>
      <div className="sd-sides" role="group" aria-label={d.content}>
        <button
          type="button"
          aria-pressed={!receive}
          data-side="sender"
          onClick={() => {
            side(false);
            display(false);
          }}
        >
          <Icon name="edit" size={16} />
          {d.send}
        </button>
        <button type="button" aria-pressed={receive} data-side="reader" onClick={() => side(true)}>
          <Icon name="eye" size={17} />
          {d.receive}
        </button>
      </div>
      <section className="sd-card sd-sender" aria-label={d.send}>
        <div role="tablist" aria-label={d.content} className="sd-kinds">
          {kinds.map((name) => (
            <button
              type="button"
              role="tab"
              key={name}
              data-type={name}
              id={"type-" + name}
              aria-selected={name === kind}
              aria-controls="draft-form"
              tabIndex={name === kind ? 0 : -1}
              disabled={locked}
              onClick={() => select(name)}
              onKeyDown={keys}
            >
              <Icon name={kindIcons[name]} />
              {d[name]}
            </button>
          ))}
        </div>
        <div id="draft-form" role="tabpanel" aria-labelledby={"type-" + kind}>
          <form
            className="compose"
            autoComplete="off"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (!e.repeat && !locked) submit();
              }
            }}
          >
            <div className="sd-draft" key={kind}>
              {text ? (
                <TextEditor
                  value={draft.value}
                  code={code}
                  onChange={(value) => update({ value })}
                  locked={locked}
                  submit={submit}
                  invalid={disabled}
                />
              ) : (
                <PasswordFields draft={draft} locked={locked} update={update} />
              )}
              <div className="sd-size">
                <span id="size" className={over ? "danger" : ""}>
                  {bytes.toLocaleString(lang)} / {maxBytes.toLocaleString(lang)} B
                </span>
                {draft.value && !locked && (
                  <button
                    type="button"
                    className="quiet"
                    data-action="clear"
                    onClick={() => {
                      update({ value: "" });
                      document.getElementById("secret")?.focus();
                    }}
                  >
                    <Icon name="x" size={14} />
                    {text ? t("clear") : d.clearPassword}
                  </button>
                )}
              </div>
              {over && (
                <p className="danger" role="alert">
                  {t("limit")}
                </p>
              )}
              {kind === "credentials" && draft.value && !draft.user.trim() && (
                <p className="sd-fine" role="status">
                  {d.fieldRequired}
                </p>
              )}
            </div>
            <AliasField ui={ui} value={alias} onChange={onAlias} invalid={invalidLabel} disabled={locked} />
            <div className="settings">
              <button
                className="sd-compact"
                type="button"
                aria-expanded={open}
                aria-controls="sd-choices"
                data-action="options"
                title={d.configure}
                onClick={() => configure(!open)}
              >
                <span>
                  <Icon name="eye" size={16} />
                  {count}
                </span>
                <span>
                  <Icon name="clock" size={16} />
                  {duration(ttl)}
                </span>
                <Icon name="chevron" size={16} />
              </button>
              <fieldset disabled={locked} id="sd-choices" aria-label={t("options")}>
                <div>
                  <span id="reads-label">
                    <Icon name="eye" size={16} />
                    {t("maxReads")}
                  </span>
                  <Segmented
                    labelledBy="reads-label"
                    value={views}
                    options={viewOptions}
                    onChange={onViews}
                  />
                </div>
                <div>
                  <span id="ttl-label">
                    <Icon name="clock" size={16} />
                    {ui.t.timeLeft}
                  </span>
                  <Segmented labelledBy="ttl-label" value={ttl} options={ttlOptions} onChange={onTtl} />
                </div>
              </fieldset>
              {(retry || ended) && (
                <div className="recovery" role="alert" id="retry-hint">
                  <Icon name={ended ? "clock" : "alert"} />
                  <div>
                    {error && <strong>{t(error)}</strong>}
                    {retry && (
                      <p>
                        {t("retryHint", {
                          time: new Intl.DateTimeFormat(lang, {
                            hour: "2-digit",
                            minute: "2-digit",
                            second: "2-digit",
                          }).format(retryUntil),
                        })}
                      </p>
                    )}
                  </div>
                </div>
              )}
              {!ended && (
                <button
                  className="btn primary sd-create"
                  data-action="save"
                  type="submit"
                  disabled={disabled}
                  aria-describedby={retry ? "retry-hint" : undefined}
                  aria-keyshortcuts="Control+Enter Meta+Enter"
                >
                  <Icon
                    name={encrypting || retry ? "refresh" : "link"}
                    className={encrypting ? "spin" : ""}
                  />
                  {t(action)}
                </button>
              )}
              {(retry || ended) && (
                <button type="button" className="btn edit-draft" disabled={encrypting} onClick={onEdit}>
                  {t("editDraft")}
                </button>
              )}
              {error && !retry && !ended && (
                <p className="danger" role="alert">
                  {t(error)}
                </p>
              )}
            </div>
          </form>
        </div>
      </section>
      <section className="sd-card sd-preview" aria-label={d.preview}>
        <div className="sd-view-bar">
          <Icon name="eye" size={17} />
          {d.preview}
        </div>
        {ready && preview ? (
          <Reading content={draft} finish={() => display(false)} />
        ) : (
          <PreviewSeal
            count={views}
            remaining={duration(ttl)}
            onReveal={() => display(true)}
            disabled={!ready}
          />
        )}
        <button
          className="quiet sd-back"
          type="button"
          data-action="back-to-editor"
          onClick={() => {
            side(false);
            display(false);
          }}
        >
          <Icon name="edit" size={16} />
          {d.editBack}
        </button>
      </section>
      <p className="sd-local">
        <Icon name="shield" size={15} />
        {t("local")}
      </p>
    </div>
  );
}
