import { useI18n } from "../lib/i18n";
import { Icon } from "../ui/icons";

export function NotFound() {
  const { t } = useI18n();
  return (
    <main className="container viewer">
      <section className="panel ending">
        <span className="glyph"><Icon name="ghost" size={28} /></span>
        <h1>404 · {t("notfound")}</h1>
        <a href="/" className="btn"><Icon name="home" />{t("home")}</a>
      </section>
    </main>
  );
}
