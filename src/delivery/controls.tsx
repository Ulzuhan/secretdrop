import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "../ui/icons";
import { useI18n } from "../lib/i18n";
import { useHideOnLeave } from "../hooks/use-hide-on-leave";
import { useCopy } from "../hooks/use-copy";
import { deliveryText } from "./copy";

export function Mini({
  icon,
  label,
  action,
  onClick,
  pressed,
  disabled,
}: {
  icon: IconName;
  label: string;
  action: string;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="sd-mini"
      data-action={action}
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name={icon} />
    </button>
  );
}

export function Sheet({
  title,
  name,
  children,
  close,
}: {
  title: string;
  name: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const { lang } = useI18n();
  const outside = useRef(false);
  useLayoutEffect(() => {
    const el = ref.current!;
    const previous = document.activeElement;
    el.showModal();
    el.querySelector<HTMLElement>("[data-initial]")?.focus({ preventScroll: true });
    return () => {
      el.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby={heading}
      data-sheet={name}
      className={"sd-scope sd-sheet sd-" + name + "-sheet"}
      onCancel={(e) => {
        e.stopPropagation();
        e.preventDefault();
        close();
      }}
      onPointerDown={(e) => {
        outside.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (outside.current && e.target === e.currentTarget) close();
        outside.current = false;
      }}
    >
      <div className="sd-sheet-body">
        <div className="sd-sheet-head">
          <h2 id={heading} tabIndex={-1} data-initial={name === "edit" ? undefined : ""}>
            {title}
          </h2>
          <Mini action="dismiss" icon="x" label={deliveryText(lang).close} onClick={close} />
        </div>
        {children}
      </div>
    </dialog>,
    document.body,
  );
}

function Manual({
  value,
  hidden,
  link,
  close,
}: {
  value: string;
  hidden: boolean;
  link: boolean;
  close: () => void;
}) {
  const { lang, t } = useI18n();
  const d = deliveryText(lang);
  const [shown, show] = useState(!hidden);
  const [selected, select] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (hidden) {
      show(false);
      select(false);
    }
  }, [hidden]);
  function conceal() {
    show(false);
    select(false);
  }
  useHideOnLeave(conceal);
  useEffect(() => {
    if (!hidden || !shown || link) return;
    const alarm = window.setTimeout(conceal, 30000);
    return () => window.clearTimeout(alarm);
  }, [shown, hidden, link]);
  function mark() {
    show(true);
    requestAnimationFrame(() => {
      const input = field.current;
      if (!input) return;
      input.focus();
      input.select();
      input.setSelectionRange(0, input.value.length);
      select(input.selectionStart === 0 && input.selectionEnd === input.value.length);
    });
  }
  return (
    <Sheet name="manual" title={d.manual} close={close}>
      <p>{d.blockedBody}</p>
      {shown ? (
        <textarea
          className="sd-manual"
          readOnly
          ref={field}
          value={value}
          autoComplete="off"
          dir="auto"
          aria-label={link ? d.selectLink : t("secret")}
          spellCheck={false}
          translate="no"
          onSelect={(e) =>
            select(e.currentTarget.selectionStart === 0 && e.currentTarget.selectionEnd === value.length)
          }
        />
      ) : (
        <div className="sd-protected">
          <Icon name="eyeOff" />
          {d.hidden}
        </div>
      )}
      <div role="status">{selected && <p className="sd-fine">{d.selected}</p>}</div>
      <div className="sd-actions">
        <button type="button" className="btn" onClick={close}>
          {d.done}
        </button>
        <button type="button" className="btn primary" data-action="select" onClick={mark}>
          <Icon name="copy" size={16} />
          {shown ? (link ? d.selectLink : d.select) : d.showSelect}
        </button>
      </div>
    </Sheet>
  );
}

export function Copy({
  value,
  hidden = false,
  subject,
  action = "copy-secret",
  link = false,
  enabled,
}: {
  value: string;
  hidden?: boolean;
  subject?: string;
  action?: string;
  link?: boolean;
  enabled?: () => boolean;
}) {
  const { lang, t } = useI18n();
  const d = deliveryText(lang);
  const { state, copy, reset } = useCopy(value);
  const copied = state === "copied";
  const label = copied ? d.copied : link ? t("copyLink") : d.copy;
  const name = subject ? label + " · " + subject : label;
  return (
    <>
      <button
        type="button"
        data-action={action}
        className={(subject ? "sd-mini" : "btn primary") + (copied ? " sd-success" : "")}
        title={name}
        aria-label={name}
        onClick={() => {
          if (!enabled || enabled()) void copy();
        }}
      >
        <Icon name={copied ? "check" : "copy"} />
        <span className={subject ? "sd-sr" : undefined} aria-live="polite">
          {name}
        </span>
      </button>
      {state === "failed" && <Manual value={value} hidden={hidden} link={link} close={reset} />}
    </>
  );
}
