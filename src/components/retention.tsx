import { useEffect, useRef } from "react";
import { useI18n } from "../lib/i18n";
import { Icon } from "../ui/icons";

export function Retention({ hosted, viewer = false }: { hosted: boolean; viewer?: boolean }) {
  const { t, lang } = useI18n();
  const details = useRef<HTMLDetailsElement>(null);
  const prefix = lang === "en" ? "" : "/" + lang;
  useEffect(() => {
    // En el visor el fragmento es exclusivamente la clave del destinatario.
    if (viewer) return;
    const reveal = () => {
      const requested = !location.hash && new URLSearchParams(location.search).get("privacy") === "1";
      if ((requested || location.hash === "#retention") && details.current) {
        details.current.open = true;
        details.current.scrollIntoView({ block: "start" });
      }
    };
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, [viewer]);

  const rows = [
    ["key", "accessTitle", "accessBody"],
    ["flame", "spentTitle", "spentBody"],
    ["clock", "expiryTitle", "expiryBody"],
    ["inbox", "backupTitle", hosted ? "backupBody" : "otherBackups"],
  ] as const;

  return (
    <details ref={details} id={viewer ? undefined : "retention"} className="retention">
      <summary>
        <Icon name="shield" size={19} />
        <span>{t("retention")}</span>
        <Icon name="chevron" size={17} />
      </summary>
      <dl>
        {rows.map(([icon, title, body]) => (
          <div key={title}>
            <dt><Icon name={icon} size={17} />{t(title)}</dt>
            <dd>{t(body)}</dd>
          </div>
        ))}
      </dl>
      {hosted && (
        <a className="notice-link" href={`https://kaicorplabs.com${prefix}/privacy/#secretdrop`}
          target="_blank" rel="noopener noreferrer">
          {t("privacyLink")} <Icon name="arrow" size={16} />
        </a>
      )}
    </details>
  );
}
