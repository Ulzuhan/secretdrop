import { useI18n } from "../lib/i18n";
import { LockArt } from "../ui/lock-art";
import { Icon } from "../ui/icons";
import { deliveryText } from "./copy";

export function PreviewSeal({
  count,
  remaining,
  onReveal,
  disabled = false,
  linkLabel,
}: {
  count: number;
  remaining: string;
  onReveal: () => void;
  disabled?: boolean;
  linkLabel?: string;
}) {
  const { t, lang } = useI18n();
  const d = deliveryText(lang);
  return (
    <div className="sd-seal">
      <div className="sd-lock">
        <LockArt />
      </div>
      <h3>{d.readerTitle}</h3>
      <p>{d.readWarning}</p>
      <div className="sd-terms">
        <span>
          <Icon name="eye" size={16} />
          {count === 1 ? d.one : t("many", { n: count })}
        </span>
        <span>
          <Icon name="clock" size={16} />
          {remaining}
        </span>
      </div>
      <button
        className="btn sd-tint"
        type="button"
        data-action={linkLabel ? "open-link" : "preview-reveal"}
        disabled={disabled}
        onClick={onReveal}
        aria-describedby="sd-cost"
      >
        <Icon name={linkLabel ? "external" : "unlock"} />
        {linkLabel ?? t("reveal")}
      </button>
      <p className="sd-fine" id="sd-cost">
        <Icon name="shield" size={15} />
        {linkLabel ? d.openNote : disabled ? d.previewEmpty : d.previewHint}
      </p>
    </div>
  );
}
