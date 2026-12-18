import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Icon, type IconName } from "../ui/icons";
import { useHideOnLeave } from "../hooks/use-hide-on-leave";
import { useI18n } from "../lib/i18n";
import type { SecretPayload } from "../lib/api";
import type { Content, Kind } from "./content";
import { Copy, Mini, Sheet } from "./controls";
import { deliveryText } from "./copy";
import { ReadingText } from "./text";

export type ReadInfo = Pick<SecretPayload, "viewCount" | "maxViews" | "expiresAt" | "burned">;
export const kindIcons = {
  password: "key",
  credentials: "badge",
  message: "document",
  code: "code",
} as const satisfies Record<Kind, IconName>;

function useCurtain(initial: number) {
  const [seconds, change] = useState(initial);
  const [left, tick] = useState(initial);
  const [hidden, hide] = useState(() => document.hidden);
  const deadline = useRef(0);
  const conceal = useCallback(() => {
    deadline.current = 0;
    hide(true);
  }, []);
  const show = useCallback((duration: number) => {
    tick(duration);
    change(duration);
    hide(false);
    deadline.current = duration ? Date.now() + duration * 1000 : 0;
  }, []);
  useHideOnLeave(conceal);
  useEffect(() => {
    if (!seconds || hidden) return;
    if (!deadline.current) deadline.current = Date.now() + seconds * 1000;
    // One wake-up per displayed second. Recalculate against the absolute
    // deadline after focus or timer throttling.
    let timer: number;
    function check() {
      window.clearTimeout(timer);
      const ms = deadline.current - Date.now();
      if (ms <= 0) return conceal();
      const remaining = Math.ceil(ms / 1000);
      tick(remaining);
      timer = window.setTimeout(check, ms - (remaining - 1) * 1000);
    }
    timer = window.setTimeout(check, Math.min(1000, Math.max(0, deadline.current - Date.now())));
    window.addEventListener("focus", check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", check);
    };
  }, [seconds, hidden, conceal]);
  return { seconds, left, hidden, conceal, show };
}

function Credentials({ content }: { content: Content }) {
  const { lang } = useI18n();
  const d = deliveryText(lang);
  const [masked, mask] = useState(false);
  return (
    <div className="sd-values">
      {(["site", "user", "value"] as const).map((field) => {
        const pass = field === "value";
        const label = pass ? d.password : d[field];
        return (
          content[field] && (
            <div className="sd-pair" key={field}>
              <div>
                <small>{label}</small>
                <b translate="no" dir="auto">
                  {pass && masked ? "••••••••••••" : content[field]}
                </b>
              </div>
              {pass && (
                <Mini
                  action="mask-credential"
                  label={(masked ? d.show : d.hide) + " · " + label}
                  icon={masked ? "eye" : "eyeOff"}
                  onClick={() => mask(!masked)}
                />
              )}
              <Copy
                value={content[field]}
                hidden={pass && masked}
                action={pass ? "copy-pass" : "copy-" + field}
                subject={label}
              />
            </div>
          )
        );
      })}
    </div>
  );
}

export function Reading({
  content,
  info,
  finish,
}: {
  content: Content;
  info?: ReadInfo;
  finish: () => void;
}) {
  const { lang, t, date } = useI18n();
  const d = deliveryText(lang);
  const { value, kind } = content;
  const isText = kind === "message" || kind === "code";
  const [big, expand] = useState(false);
  const [confirm, ask] = useState(false);
  const { seconds, left, hidden, show, conceal } = useCurtain(isText ? 0 : 30);
  const heading = useRef<HTMLHeadingElement>(null);
  const last = !!info?.burned;
  const unhide = useRef<HTMLButtonElement>(null);
  const countdown = useId();
  const hiddenHint = useId();
  const expanded = useRef(false);
  useEffect(() => {
    const collapsed = expanded.current && !big;
    expanded.current = big;
    // The old control may have been unmounted. Return to a safe control or
    // title, never the plaintext, and leave other dialogs and menus alone.
    function restoreFocus() {
      if (document.hidden || !heading.current) return;
      const reading = heading.current.closest(".sd-reading");
      const active = document.activeElement;
      if (active !== document.body && !reading?.contains(active)) return;
      const expandButton = collapsed && reading?.querySelector<HTMLButtonElement>('[data-action="expand-text"]');
      const target = hidden ? unhide.current : expandButton || heading.current;
      target?.focus({ preventScroll: true });
      const bounds = target?.getBoundingClientRect();
      if (bounds && (bounds.top < 0 || bounds.bottom > window.innerHeight)) {
        target?.scrollIntoView({ block: "nearest" });
      }
    }
    if (!document.hidden) {
      restoreFocus();
      return;
    }
    document.addEventListener("visibilitychange", restoreFocus);
    return () => document.removeEventListener("visibilitychange", restoreFocus);
  }, [hidden, big]);
  const Title = info ? "h1" : "h3";
  const timer = seconds ? d.hideIn + " " + left + " s" : d.noAuto;
  const body = (
    <div className={"sd-reading sd-" + kind} data-state={hidden ? "hidden" : "revealed"}>
      <div className="sd-reading-title">
        <span className="sd-symbol">
          <Icon name={kindIcons[kind]} size={21} />
        </span>
        <Title tabIndex={-1} ref={heading}>
          {d[kind]}
        </Title>
        {info && (
          <span className="sd-count">
            <span className="sd-sr">{t("reads")} </span>
            <Icon name="eye" size={16} />
            {info.viewCount} / {info.maxViews}
          </span>
        )}
      </div>
      {info && !last && (
        <p className="sd-expiry">
          <Icon name="clock" size={15} />
          {t("expires")} {date(info.expiresAt)}
        </p>
      )}
      {hidden ? (
        <div className="sd-protected">
          <Icon name="eyeOff" size={30} />
          <strong role="status">{d.hidden}</strong>
          <p id={hiddenHint}>{d.hiddenBody}</p>
          <button ref={unhide} className="btn sd-tint" data-action="unhide" type="button"
            aria-describedby={hiddenHint} onClick={() => show(seconds)}>
            <Icon name="eye" />
            {d.showAgain}
          </button>
        </div>
      ) : (
        <>
          {isText ? (
            <ReadingText value={value} code={kind === "code"} expanded={big} onExpand={() => expand(!big)} />
          ) : kind === "credentials" ? (
            <Credentials content={content} />
          ) : (
            <pre dir="ltr" className="sd-pass-value" translate="no" tabIndex={0}>
              {value}
            </pre>
          )}
          <div className="sd-read-tools">
            <button type="button" className="quiet" data-action="hide" onClick={conceal}>
              <Icon name="eyeOff" size={16} />
              {d.hide}
            </button>
            <label className="sd-timer" title={d.countdown}>
              {seconds ? (
                <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true">
                  <circle
                    cx="9"
                    cy="9"
                    r="7"
                    fill="none"
                    stroke="currentColor"
                    opacity=".25"
                    strokeWidth="2"
                  />
                  <circle
                    cx="9"
                    cy="9"
                    r="7"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    pathLength="100"
                    strokeDasharray={Math.ceil((left / seconds) * 100) + " 100"}
                    transform="rotate(-90 9 9)"
                  />
                </svg>
              ) : (
                <Icon name="timer" size={16} />
              )}
              <span id={countdown} role="timer" aria-live="off">{timer}</span>
              <Icon name="chevron" size={14} />
              <select
                aria-label={d.auto}
                aria-describedby={countdown}
                value={seconds}
                data-action="timer"
                onChange={(e) => show(Number(e.target.value))}
              >
                {[15, 30, 60, 0].map((s) => (
                  <option value={s} key={s}>
                    {s ? s + " s" : d.never}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </>
      )}
      <p className={"sd-note" + (last ? " sd-warning" : "")}>
        <Icon name={last ? "flame" : "info"} size={17} />
        {!info ? d.previewLocal : last ? d.last : d.another}
      </p>
      <div className="sd-actions">
        <button
          type="button"
          className="btn"
          data-action="finish"
          onClick={() => {
            if (last) ask(true);
            else finish();
          }}
        >
          {info ? d.closeView : d.hidePreview}
        </button>
        {kind !== "credentials" && <Copy hidden={hidden} value={value} />}
      </div>
    </div>
  );
  return (
    <>
      {big ? (
        <Sheet name="reader" title={info ? t("decrypted") : d.preview} close={() => expand(false)}>
          {body}
        </Sheet>
      ) : (
        body
      )}
      {confirm && (
        <Sheet name="last" title={d.closeLast} close={() => ask(false)}>
          <p>{d.closeLastBody}</p>
          <div className="sd-actions">
            <button type="button" className="btn" onClick={() => ask(false)}>
              {d.cancel}
            </button>
            <button type="button" className="btn primary" data-action="confirm" onClick={finish}>
              {d.closeView}
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}
