import { useEffect, useRef, useState } from "react";
import { serverNow } from "../lib/time";
import { useI18n } from "../lib/i18n";
import { Icon } from "../ui/icons";
import { LockArt } from "../ui/lock-art";
import type { Locale } from "../dashboard/copy";
import { active, type Item } from "../dashboard/links";
import { deliveryText } from "../delivery/copy";
import { Copy, Sheet } from "../delivery/controls";
import { PreviewSeal } from "../delivery/preview";

export interface ShareableSecret {
  id: string;
  url: string;
  expiresAt: number;
  maxViews: number;
}

function ShareSheet({ url, close, enabled }: { url: string; close: () => void; enabled: () => boolean }) {
  const { lang } = useI18n();
  const d = deliveryText(lang);
  const supported = typeof navigator.share === "function";
  const [failed, fail] = useState(false);
  const [busy, wait] = useState(false);
  async function send() {
    if (busy || !enabled()) return;
    wait(true);
    fail(false);
    try {
      // Only an explicit second click passes the complete URL to the native share sheet.
      // Never include an alias, plaintext, account identity or a tracking URL.
      await navigator.share({ url, title: "SecretDrop" });
      close();
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) fail(true);
    } finally {
      wait(false);
    }
  }
  return (
    <Sheet name="share" title={d.sheet} close={close}>
      <div className="sd-link-brand">
        <span className="sd-symbol">
          <Icon name="lock" size={22} />
        </span>
        <div>
          <strong>SecretDrop</strong>
          <small>{location.host}</small>
        </div>
      </div>
      <p>{d.copyPrompt}</p>
      {!supported && <p className="sd-fine">{d.noShare}</p>}
      {failed && (
        <p className="danger" role="alert">
          {d.failedShare}
        </p>
      )}
      <div className="sd-stack">
        {supported && (
          <button
            type="button"
            className="btn"
            data-action="native-share"
            onClick={() => void send()}
            disabled={busy}
          >
            <Icon name="share" />
            {d.nativeShare}
          </button>
        )}
        <Copy link action="sheet-copy" enabled={enabled} value={url} />
      </div>
    </Sheet>
  );
}

export function ShareResult({
  secret,
  onReset,
  onInactive,
  ui,
  onDone,
  current,
  now,
  onRevoke,
}: {
  ui: Locale;
  onDone: () => void;
  secret: ShareableSecret | "inactive";
  onReset: () => void;
  onInactive: () => void;
  current?: Item;
  now: number;
  onRevoke: (id: string) => void;
}) {
  const { t, date, lang } = useI18n();
  const d = deliveryText(lang);
  const [sharing, share] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const expiresAt = secret === "inactive" ? null : secret.expiresAt;
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.closest("dialog")?.scrollTo(0, 0);
  }, [expiresAt]);
  useEffect(() => {
    if (expiresAt === null) return;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      clearTimeout(timer);
      const left = expiresAt - serverNow();
      if (left <= 0) onInactive();
      else timer = setTimeout(check, left);
    };
    check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", check);
    };
  }, [expiresAt, onInactive]);
  if (secret === "inactive" || (current && !active(current, now))) {
    return (
      <section className="sd-scope sd-ended result">
        <div className="sd-lock">
          <LockArt />
        </div>
        <div className="result-content" role="status">
          <h2 tabIndex={-1} ref={heading}>
            {t("inactive")}
          </h2>
          <p>{t("inactiveDesc")}</p>
          <button className="btn primary" type="button" onClick={onReset}>
            <Icon name="plus" />
            {t("new")}
          </button>
        </div>
      </section>
    );
  }
  const { url, id, maxViews } = secret;
  const used = current?.viewCount ?? 0;
  function enabled() {
    if (expiresAt === null || serverNow() >= expiresAt) {
      onInactive();
      return false;
    }
    return true;
  }
  const openLink = () => {
    if (enabled()) window.open(url, "_blank", "noopener,noreferrer");
  };
  return (
    <section className="sd-scope result sd-result">
      <div className="result-content sd-card">
        <div className="sd-status">
          <h2 tabIndex={-1} ref={heading}>
            <Icon name="checkCircle" size={23} />
            {t("ready")}
          </h2>
          <span role="status">{used ? ui.t.opened : ui.t.unopened}</span>
        </div>
        <p>{t("save")}</p>
        <div className="copy-row sd-input">
          <Icon name="link" size={18} />
          <input
            readOnly
            aria-label={t("link")}
            value={url}
            dir="ltr"
            autoComplete="off"
            spellCheck={false}
            onFocus={(e) => e.target.select()}
            onClick={(e) => e.currentTarget.select()}
          />
        </div>
        <div className="sd-actions">
          <Copy value={url} action="copy-link" link enabled={enabled} />
          <button
            type="button"
            className="btn"
            data-action="share"
            onClick={() => {
              if (enabled()) share(true);
            }}
          >
            <Icon name="share" />
            {d.share}
          </button>
        </div>
        <div className="sd-receipt">
          {current?.alias && <strong dir="auto">{current.alias}</strong>}
          <div>
            <span>
              <Icon name="eye" size={16} />
              {d.used}
            </span>
            <b data-count={used}>
              {used} / {maxViews}
            </b>
          </div>
          <div aria-hidden="true" className="sd-meter">
            {Array.from({ length: maxViews }, (_, n) => (
              <i key={n} className={n < used ? "sd-filled" : ""} />
            ))}
          </div>
          <div>
            <span>
              <Icon name="clock" size={16} />
              {t("expires")}
            </span>
            <b>{date(secret.expiresAt)}</b>
          </div>
        </div>
        <div className="result-actions">
          {current && (
            <button
              className="quiet sd-revoke"
              type="button"
              data-action="revoke-link"
              onClick={() => {
                if (enabled()) onRevoke(id);
              }}
            >
              <Icon name="unlink" size={16} />
              {ui.t.revoke}
            </button>
          )}
          <button type="button" className="quiet" onClick={onReset}>
            <Icon name="plus" size={16} />
            {t("new")}
          </button>
          <button className="btn" type="button" data-action="done" onClick={onDone}>
            {ui.t.done}
          </button>
        </div>
      </div>
      <section className="sd-card sd-preview" aria-label={ui.t.openLink}>
        <div className="sd-view-bar">
          <Icon name="lock" size={16} />
          {d.receive}
        </div>
        <PreviewSeal
          linkLabel={ui.t.openLink}
          count={Math.max(0, maxViews - used)}
          remaining={ui.remaining(secret.expiresAt - now)}
          onReveal={openLink}
        />
      </section>
      {sharing && <ShareSheet url={url} enabled={enabled} close={() => share(false)} />}
    </section>
  );
}
