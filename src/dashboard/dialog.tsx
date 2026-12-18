import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Icon } from "../ui/icons";
import { useI18n } from "../lib/i18n";
import { choose } from "../suite/ToolHeader";
import catalog from "../suite/catalog.json";
import type { Locale } from "./copy";

export type Sheet = "detail" | "revoke" | "edit" | "preview" | "create" | "discard";
type Layer = { mode: Sheet; id?: string };

// El historial contiene un número de paso. Nunca una clave, un ID de
// secreto, un alias o un borrador. Avanzar no vuelve a abrir un diálogo.
export function useSheets() {
  const [stack, setStack] = useState<Layer[]>([]);
  const top = useRef<Layer | undefined>(undefined);
  useLayoutEffect(() => {
    top.current = stack.at(-1);
  }, [stack]);
  // Un cierre asíncrono sólo puede afectar a la misma instancia del diálogo.
  const isCurrent = () => top.current === stack.at(-1);
  const position = useRef(0);
  const closing = useRef(false);
  const session = useId();
  const opener = useRef("");
  useEffect(() => {
    // useId es estable entre montajes. Añadir un valor por documento evita
    // confundir un paso anterior a la recarga con esta página.
    opener.current = session + window.performance.timeOrigin;
    const back = (e: PopStateEvent) => {
      const next = e.state?.panel === opener.current ? Number(e.state.step) || 0 : 0;
      const delta = position.current - next;
      position.current = next;
      closing.current = false;
      if (delta > 0) setStack((prev) => prev.slice(0, -delta));
    };
    const leave = () => flushSync(() => setStack([]));
    window.addEventListener("popstate", back);
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("popstate", back);
      window.removeEventListener("pagehide", leave);
    };
  }, [session]);
  const open = useCallback(
    (mode: Sheet, id?: string) => {
      if (closing.current || stack.some((s) => s.mode === mode)) return;
      history.pushState({ panel: opener.current, step: ++position.current }, "", location.href);
      setStack((prev) => [...prev, { mode, id }]);
    },
    [stack],
  );
  const close = useCallback((count = 1) => {
    if (closing.current) return;
    if (history.state?.panel === opener.current && position.current >= count) {
      closing.current = true;
      history.go(-count);
    } else setStack((prev) => prev.slice(0, -count));
  }, []);
  return { stack, open, close, isCurrent };
}

function currentMode() {
  const selected = document.querySelector<HTMLElement>(".kn [data-kn-mode][aria-pressed=true]");
  if (selected?.dataset.knMode) return selected.dataset.knMode;
  // The shared header can mount after DOMContentLoaded. Its first menu
  // opening then sets aria-pressed. Until then, read the same preference.
  const theme = document.documentElement.dataset.theme;
  try {
    const stored = localStorage.getItem("color-scheme");
    if (stored === "system" || stored === theme) return stored;
  } catch {
    // Preferences may be blocked even though an explicit theme was applied.
  }
  const system = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  return !theme || theme === system ? "system" : theme;
}

type Props = { mode: Sheet; label: string; ui: Locale; onClose: () => void; children: ReactNode; busy?: boolean };
export function Dialog({ mode, label, ui, onClose, children, busy }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const { text, lang } = useI18n();
  const outside = useRef(false);
  useLayoutEffect(() => {
    const el = ref.current!;
    const previous = document.activeElement as HTMLElement | null;
    const current = el.querySelector<HTMLElement>("[data-current]")?.dataset.current;
    const trigger =
      mode === "detail"
        ? '[data-item="' + current + '"] .openRow'
        : mode === "create"
          ? '[data-action="new"]'
          : '[data-action="' + mode + '"]';
    el.showModal();
    (el.querySelector<HTMLElement>("[data-focus]") ?? el.querySelector("h2"))?.focus({ preventScroll: true });
    return () => {
      el.close();
      queueMicrotask(() => {
        if (el.open) return;
        const parent = document.querySelector<HTMLElement>("dialog[open]:last-of-type") ?? document;
        const prior =
          previous?.isConnected &&
          previous.matches("button,summary,input,a,textarea") &&
          parent.contains(previous) &&
          !previous.closest("[inert]")
            ? previous
            : null;
        const target =
          prior ??
          parent.querySelector<HTMLElement>(trigger) ??
          parent.querySelector<HTMLElement>('[data-action="preview"]') ??
          parent.querySelector<HTMLElement>('.openRow[aria-current="true"],.closeLayer');
        target?.focus({ preventScroll: true });
      });
    };
  }, [mode]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      data-layer={mode}
      className={"dialog " + mode + "Dialog"}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onPointerDown={(e) => {
        outside.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (!busy && outside.current && e.target === e.currentTarget) onClose();
        outside.current = false;
      }}
    >
      <div className="dialogInner">
        <div className="dialogHead">
          <h2 id={id} tabIndex={-1}>
            {label}
          </h2>
          {mode === "create" && (
            <label className="quickLang">
              <span aria-hidden="true">
                {lang.toUpperCase()}
                <Icon name="chevron" size={14} />
              </span>
              <select aria-label={text("language")} value={lang} onChange={(e) => choose(e.target.value)}>
                {Object.entries(catalog.langs).map(([code, name]) => (
                  <option key={code} lang={code} value={code}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {mode === "create" && (
            <label className="iconbtn quickTheme" title={text("appearance")}>
              <Icon name="sun" className="light-mode" />
              <Icon name="moon" className="dark-mode" />
              <select
                aria-label={text("appearance")}
                defaultValue={currentMode()}
                onFocus={(e) => { e.currentTarget.value = currentMode(); }}
                onChange={(e) => document.dispatchEvent(new CustomEvent("kc:set-theme", { detail: e.target.value }))}
              >
                {(["system", "light", "dark"] as const).map((key) => (
                  <option value={key} key={key}>{text(key)}</option>
                ))}
              </select>
            </label>
          )}
          <button
            aria-label={ui.t.close}
            type="button"
            className="iconbtn closeLayer"
            disabled={busy}
            onClick={onClose}
          >
            <Icon name="x" size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
