import { useNow } from "../hooks/use-now";
import type { SecretSummary } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { elapsedFraction, formatRemaining } from "../lib/time";
import { Icon } from "../ui/icons";

export function Vault({ items: records, error, refreshing, onRefresh }: {
  items: SecretSummary[] | null;
  error: boolean;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const { t, lang, date } = useI18n();
  const now = useNow(records);
  const items = records?.filter(s => s.expiresAt > now) ?? null;
  return (
    <section className="vault" aria-labelledby="active">
      <div className="vault-head">
        <h2 id="active">{t("active")}{items && <span>{items.length}</span>}</h2>
        <button className="btn" type="button" onClick={onRefresh} disabled={refreshing} aria-label={t("refresh")}>
          <Icon name="refresh" size={16} className={refreshing ? "spin" : ""} />
          <span>{t("refresh")}</span>
        </button>
      </div>
      {error && <p role="alert" className="danger">{t("listError")}</p>}
      {!items && !error && <p role="status" className="panel empty">{t("loadingList")}</p>}
      {items && (items.length === 0 ? (
        <div className="panel empty">
          <Icon name="inbox" size={27} />
          <h3>{t("empty")}</h3>
          <p>{t("emptyDesc")}</p>
        </div>
      ) : (
        <>
          <div className="panel records">
            <table aria-labelledby="active">
              <thead>
                <tr><th>{t("id")}</th><th>{t("remaining")}</th><th>{t("reads")}</th><th>{t("status")}</th></tr>
              </thead>
              <tbody>
                {items.map(s => {
                  const ratio = 1 - elapsedFraction(s.createdAt, s.expiresAt, now);
                  return (
                    <tr key={s.id}>
                      <th scope="row">
                        <div className="identity">
                          <span className="glyph"><Icon name="lock" size={19} /></span>
                          <div><code>/v/{s.id}</code><small>{date(s.createdAt)}</small></div>
                        </div>
                      </th>
                      <td>
                        <span className="stat" title={date(s.expiresAt)}>
                          <svg viewBox="0 0 20 20" width="18" height="18" fill="none" strokeWidth="2.7" aria-hidden="true">
                            <circle cx="10" cy="10" r="8" stroke="var(--line)" />
                            <circle cx="10" cy="10" r="8" stroke="var(--accent)" pathLength="1"
                              transform="rotate(-90 10 10)" strokeDasharray={`${ratio} 1`} />
                          </svg>
                          {formatRemaining(s.expiresAt, now, lang)}
                        </span>
                      </td>
                      <td><span className="stat"><Icon name="eye" size={17} />{s.viewCount} / {s.maxViews}</span></td>
                      <td><span className={s.viewCount ? "badge read" : "badge"}>{t(s.viewCount ? "opened" : "unopened")}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="hint"><Icon name="shield" size={15} />{t("listHint")}</p>
        </>
      ))}
    </section>
  );
}
