import { useI18n } from "../lib/i18n";
import catalog from "../suite/catalog.json";

export function Footer({ showLinks }: { showLinks: boolean }) {
  const { lang, text, t } = useI18n();
  const prefix = lang === "en" ? "" : "/" + lang;
  return (
    <footer>
      <div className="container footer-row">
        <a href={`https://kaicorplabs.com${prefix}/`} className="brand">
          <img src="/kaicorp-mark.png" alt="" width="18" height="18" />
          <span>{t("built")} <strong>KaiCorp Labs</strong></span>
        </a>
        {showLinks && (
          <nav aria-label={text("applications")}>
            {catalog.services.map(({ slug, url, app_path, name }) =>
              slug === "secretdrop" ? <strong key={slug} aria-current="page">{name}</strong> :
                <a key={slug} href={app_path ? url + app_path + "?lang=" + lang : lang === "en" ? url : url + "/?lang=" + lang}>{name}</a>,
            )}
            <a href={"https://account.kaicorplabs.com/?lang=" + lang}>{text("myAccount")}</a>
            <a href={`https://kaicorplabs.com${prefix}/privacy/#secretdrop`}>{text("privacyLabel")}</a>
          </nav>
        )}
        <a href="https://github.com/Ulzuhan/secretdrop">{t("source")}</a>
      </div>
    </footer>
  );
}
