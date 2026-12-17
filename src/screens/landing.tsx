import { useState } from "react";
import { Retention } from "../components/retention";
import { LifecycleDemo } from "../components/lifecycle-demo";
import { useI18n } from "../lib/i18n";
import { clearLandingSessionSuppression, useLandingSession } from "../lib/use-landing-session";
import { Icon } from "../ui/icons";

const features = [
  ["shield", "local", "localDesc"],
  ["key", "key", "keyDesc"],
  ["flame", "auto", "autoDesc"],
] as const;

export function Landing({ enrollUrl, sessionUrl, hosted }: {
  hosted: boolean;
  enrollUrl: string | null;
  sessionUrl: string | null;
}) {
  const { t, text } = useI18n();
  const session = useLandingSession(sessionUrl, "/api/auth/login");
  const [signinFailed, setSigninFailed] = useState(
    () => new URLSearchParams(window.location.search).get("error") === "signin",
  );
  const dismiss = () => {
    setSigninFailed(false);
    const url = new URL(window.location.href);
    url.searchParams.delete("error");
    window.history.replaceState(null, "", url);
  };

  return (
    <main className="container landing">
      {signinFailed && <div role="alert" className="danger">
        <Icon name="alert" />{t("signinFailed")}
        <button type="button" className="quiet" onClick={dismiss} aria-label={text("close")}>
          <Icon name="x" />
        </button>
      </div>}

      <div className="hero">
        <div className="pitch">
          <div className="eyebrow">{t("landing")}</div>
          <h1>{t("headline")} <span>{t("gone")}</span></h1>
          <p>{t("intro")}</p>
          <div className="actions">
            {!session ? <>
              <a href="/api/auth/login" className="btn primary">
                {text("loginLabel")} <Icon name="arrow" />
              </a>
              {enrollUrl && <a href={enrollUrl} className="btn">{t("enroll")}</a>}
            </> : session.kind === "continue" ? (
              <a href="/api/auth/login" onClick={clearLandingSessionSuppression} className="btn primary">
                {t("continue", { name: session.name })} <Icon name="arrow" />
              </a>
            ) : (
              <a href={session.accountUrl} className="btn primary">
                {t(session.kind)} <Icon name="arrow" />
              </a>
            )}
          </div>
          {session && session.kind !== "continue" && (
            <small>{session.name}{session.kind === "pending" ? " · " + t("waiting") :
              session.kind === "invite_only" ? " · " + t("invite") : ""}</small>
          )}
          <small><Icon name="check" size={16} />{t("noAccount")}</small>
        </div>
        <LifecycleDemo />
      </div>
      <div className="features">
        {features.map(([icon, title, desc]) => (
          <section key={title}>
            <span className="glyph"><Icon name={icon} size={21} /></span>
            <h2>{t(title)}</h2>
            <p>{t(desc)}</p>
          </section>
        ))}
      </div>
      <Retention hosted={hosted} />
    </main>
  );
}
