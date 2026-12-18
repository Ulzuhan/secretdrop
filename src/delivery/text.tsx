import { memo, useState, useRef, type KeyboardEvent } from "react";
import { useI18n } from "../lib/i18n";
import { Mini, Sheet } from "./controls";
import { deliveryText } from "./copy";

function count(value: string, code: boolean, lang: ReturnType<typeof useI18n>["lang"]) {
  const d = deliveryText(lang);
  const n = code ? 1 + (value.match(/\n/g)?.length ?? 0) : (value.match(/\S+/gu)?.length ?? 0);
  return (
    n.toLocaleString(lang) + " " + (code ? (n === 1 ? d.newLine : d.lines) : n === 1 ? d.oneWord : d.words)
  );
}

// Bounded, text-only rendering. Never turn copied HTML into DOM or execute code.
const tokens =
  /(\/\/.*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`[^`]*`|\b(?:type|export|function|return|const|let|import|from|true|false|if|else|async|await|new|class|interface|string|number|boolean|null|void|def|for|in|var)\b|\b\d+(?:\.\d+)?\b|=>)/g;
const Snippet = memo(function Snippet({ value }: { value: string }) {
  const lines = value.split("\n");
  return (
    <code className="sd-snippet">
      {lines.map((line, index) => (
        <span key={index} className="sd-line" data-line={index + 1}>
          {line.split(tokens).map((token, i) => {
            if (i % 2 === 0) return token;
            const style = token.startsWith("//")
              ? "comment"
              : /^['"`]/.test(token)
                ? "string"
                : /^(?:[0-9]|true|false|null)/.test(token)
                  ? "literal"
                  : /^(boolean|number|void|string)$/.test(token)
                    ? "type"
                    : "keyword";
            return (
              <span key={i} className={"sd-" + style}>
                {token}
              </span>
            );
          })}
          {index !== lines.length - 1 && "\n"}
        </span>
      ))}
    </code>
  );
});

const rich = (text: string) =>
  text.length <= 24000 &&
  (text.match(/\n/g)?.length ?? 0) < 700 &&
  text.split("\n").every((line) => line.length < 1600);

export function TextEditor({
  code,
  value,
  locked,
  onChange,
  submit,
  invalid,
}: {
  code: boolean;
  value: string;
  locked: boolean;
  onChange: (value: string) => void;
  submit: () => void;
  invalid: boolean;
}) {
  const { t, lang } = useI18n();
  const d = deliveryText(lang);
  const [big, expand] = useState(false);
  const ink = useRef<HTMLDivElement>(null);
  const highlight = code && rich(value);
  const measure = count(value, code, lang);
  const name = code ? d.code : d.message;
  function keyboard(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey) || e.nativeEvent.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat && !locked && !invalid) {
      expand(false);
      submit();
    }
  }
  function field(large = false) {
    const overlay = highlight && !large;
    return (
      <div className={"sd-editor " + (code ? "sd-program" : "sd-prose") + (large ? " sd-large" : "")}>
        {overlay && (
          <div ref={ink} className="sd-ink" aria-hidden="true">
            <Snippet value={value} />
          </div>
        )}
        <textarea
          id={large ? "expanded-secret" : "secret"}
          aria-label={name}
          data-field={large ? "expanded" : "value"}
          data-initial={large ? "" : undefined}
          value={value}
          readOnly={locked}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={keyboard}
          spellCheck={false}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          translate="no"
          placeholder={code ? d.enterCode : t("placeholder")}
          wrap={code ? "off" : "soft"}
          dir={code ? "ltr" : "auto"}
          className={overlay ? "sd-overlay" : undefined}
          aria-describedby="size"
          onScroll={(e) => {
            if (overlay && ink.current) {
              ink.current.scrollTop = e.currentTarget.scrollTop;
              ink.current.scrollLeft = e.currentTarget.scrollLeft;
            }
          }}
        />
      </div>
    );
  }
  return (
    <div className="sd-field">
      <div className="sd-label-row">
        <label htmlFor="secret">{name}</label>
        <span className="sd-measure">
          {measure}
          <Mini icon="expand" action="editor" label={d.expandEditor} onClick={() => expand(true)} />
        </span>
      </div>
      {field()}
      {big && (
        <Sheet title={name} name="edit" close={() => expand(false)}>
          {field(true)}
          <div className="sd-actions">
            <span className="sd-fine">{measure}</span>
            <button className="btn primary" type="button" onClick={() => expand(false)}>
              {d.done}
            </button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

export function ReadingText({
  value,
  code,
  expanded,
  onExpand,
}: {
  value: string;
  code: boolean;
  expanded: boolean;
  onExpand: () => void;
}) {
  const { lang } = useI18n();
  const d = deliveryText(lang);
  const [wrap, setWrap] = useState(true);
  return (
    <div className={"sd-text" + (expanded ? " sd-wide" : "")}>
      <div className="sd-text-bar">
        <span>{count(value, code, lang)}</span>
        {code && (
          <Mini
            label={wrap ? d.noWrap : d.wrap}
            pressed={wrap}
            action="wrap"
            icon="wrap"
            onClick={() => setWrap(!wrap)}
          />
        )}
        <Mini
          label={expanded ? d.close : d.expandReader}
          action="expand-text"
          icon={expanded ? "shrink" : "expand"}
          onClick={onExpand}
        />
      </div>
      <div
        className={"sd-scroll" + (wrap ? " sd-wrap" : "")}
        tabIndex={0}
        role="region"
        aria-label={code ? d.code : d.message}
        translate="no"
      >
        {code && rich(value) ? (
          <Snippet value={value} />
        ) : (
          <pre dir={code ? "ltr" : "auto"} className={code ? "sd-raw" : "sd-letter"}>
            {value}
          </pre>
        )}
      </div>
    </div>
  );
}
