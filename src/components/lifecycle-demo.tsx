import { useState } from "react";
import { useI18n } from "../lib/i18n";
import { Icon } from "../ui/icons";
import { LockArt } from "../ui/lock-art";

// Ejemplo puramente ilustrativo. No crea ni abre enlaces reales.
export function LifecycleDemo() {
  const { t } = useI18n();
  const [opened, setOpened] = useState(false);
  return (
    <section className="demo" aria-label={t("demo")}>
      <LockArt open={opened} />
      <div className="sample">
        <div aria-live="polite">
          <div className="demo-title">
            <Icon name={opened ? "flame" : "lock"} size={15} />{t(opened ? "used" : "demo")}
          </div>
          <div className="example">{opened ? t("sample") : "•••• •••• ••••"}</div>
        </div>
        <button type="button" className="btn" onClick={() => setOpened(!opened)}>
          <Icon name={opened ? "refresh" : "eye"} size={16} />{t(opened ? "repeat" : "tryDemo")}
        </button>
      </div>
    </section>
  );
}
