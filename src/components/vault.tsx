import { useRef, useEffect, type RefObject } from "react";
import type { Sheet } from "../dashboard/dialog";
import { Icon } from "../ui/icons";
import { LockArt } from "../ui/lock-art";
import {
  active,
  status,
  endDate,
  hour,
  orders,
  pageSize,
  type Group,
  type Order,
  type Item,
} from "../dashboard/links";
import type { LinkState as Status } from "../lib/api";
import type { Locale } from "../dashboard/copy";
import { useI18n } from "../lib/i18n";
const groups: Group[] = ["all", "active", "ended"];
export function Badge({ value, ui }: { value: Status; ui: Locale }) {
  return (
    <span className={"badge " + value}>
      <span className="dot" />
      {ui.t[value]}
    </span>
  );
}
export function Counts({ amount, max, ui }: { amount: number; max: number; ui: Locale }) {
  return (
    <span className="counts" aria-label={amount + " " + ui.t.of + " " + max}>
      <b>{amount}</b> <span>/</span> {max}
    </span>
  );
}
export function Glyph({ item }: { item: Item }) {
  return (
    <span className={"glyph " + item.icon}>
      <Icon name={item.icon} size={20} />
    </span>
  );
}
type VaultProps = {
  ui: Locale;
  now: number;
  items: Item[];
  offset: number;
  count: number;
  page: (start: number) => void;
  current?: Item;
  query: string;
  setQuery: (s: string) => void;
  totals: Record<Group, number>;
  group: Group;
  setGroup: (v: Group) => void;
  order: Order;
  sort: (o: Order) => void;
  select: (s: Item) => void;
  start: () => void;
  refresh: () => void;
  refreshing: boolean;
  find: RefObject<HTMLInputElement | null>;
};
export function Vault({
  ui,
  items,
  offset,
  count,
  page,
  current,
  query,
  setQuery,
  totals,
  group,
  setGroup,
  order,
  sort,
  select,
  now,
  start,
  find,
  refresh,
  refreshing,
}: VaultProps) {
  const { t } = ui;
  const { t: main } = useI18n();
  const orderBox = useRef<HTMLDetailsElement>(null);
  const vault = useRef<HTMLElement>(null);
  const changePage = (target: number) => {
    if (target < 0 || target >= count) return;
    page(target);
    requestAnimationFrame(() => {
      vault.current?.querySelector<HTMLElement>(".openRow")?.focus({ preventScroll: true });
      vault.current?.scrollIntoView({ block: "start" });
    });
  };
  const closeOrder = () => {
    const menu = orderBox.current;
    if (menu?.open) {
      menu.open = false;
      menu.querySelector("summary")?.focus({ preventScroll: true });
    }
  };
  useEffect(() => {
    const outside = (e: Event) => {
      const el = orderBox.current;
      if (el?.open && !el.contains(e.target as Node)) el.open = false;
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && orderBox.current?.open) {
        e.preventDefault();
        closeOrder();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  const clear = () => {
    setQuery("");
    find.current?.focus();
  };
  return (
    <section ref={vault} className="vault panel" aria-label={t.title}>
      <div className="tools">
        <div className="tabs" role="group" aria-label={t.filters}>
          {groups.map((g) => (
            <button key={g} data-group={g} aria-pressed={group === g} onClick={() => setGroup(g)}>
              {t[g]}
              <span>{totals[g]}</span>
            </button>
          ))}
        </div>
        <div className="searchActions">
          <div className="search">
            <Icon name="search" size={17} />
            <input
              type="text"
              inputMode="search"
              ref={find}
              value={query}
              placeholder={t.search}
              aria-label={t.search}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  if (query) clear();
                  else find.current?.blur();
                }
              }}
            />
            {query ? (
              <button
                type="button"
                aria-label={t.clear}
                onClick={(e) => {
                  e.preventDefault();
                  clear();
                }}
              >
                <Icon name="x" size={16} />
              </button>
            ) : (
              <kbd>/</kbd>
            )}
          </div>
          <details className="sortMenu" data-menu="order" ref={orderBox}>
            <summary className="navbtn" aria-label={t.sort + " · " + t[order]} title={t.sort}>
              <Icon name="sort" size={17} />
            </summary>
            <div className="pop">
              <div className="smallHeading">{t.sort}</div>
              {orders.map((o) => (
                <button
                  key={o}
                  type="button"
                  aria-pressed={order === o}
                  onClick={() => {
                    sort(o);
                    closeOrder();
                  }}
                >
                  {t[o]}
                  {order === o && <Icon name="check" size={16} />}
                </button>
              ))}
              <button
                type="button"
                className="reload"
                data-action="refresh"
                disabled={refreshing}
                onClick={() => {
                  closeOrder();
                  refresh();
                }}
              >
                <Icon name="refresh" size={16} className={refreshing ? "spin" : ""} />
                {main("refresh")}
              </button>
            </div>
          </details>
        </div>
      </div>
      <span className="sr" role="status">
        {t[group]} · {count}
      </span>
      {items.length > 0 ? (
        <table className="listing" aria-label={t.title}>
          <thead>
            <tr>
              <th scope="col">{t.secret}</th>
              <th scope="col">{t.state}</th>
              <th scope="col">{t.views}</th>
              <th scope="col">{t.timeLeft}</th>
              <th scope="col">
                <span className="sr">{t.details}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const state = status(item, now),
                live = active(item, now),
                soon = live && item.expiresAt - now < hour;
              const isCurrent = current?.id === item.id;
              const alias = item.alias || "#" + item.id;
              return (
                <tr
                  key={item.id}
                  data-item={item.id}
                  data-state={state}
                  className={isCurrent ? "isSelected" : ""}
                >
                  <th scope="row" className="identity">
                    <button
                      className="openRow"
                      onClick={() => select(item)}
                      aria-current={isCurrent ? "true" : undefined}
                    >
                      <Glyph item={item} />
                      <span className="identityText">
                        <strong dir="auto" className={item.alias ? undefined : "mono"}>
                          {alias}
                        </strong>
                        <small>{ui.date(item.createdAt, now)}</small>
                      </span>
                      <span className="sr">
                        {" "}
                        · {t[state]} · {item.viewCount} {t.of} {item.maxViews} · {t.details}
                      </span>
                    </button>
                  </th>
                  <td className="cellStatus">
                    <Badge value={state} ui={ui} />
                  </td>
                  <td className="cellViews">
                    <Icon name="eye" size={15} />
                    <Counts amount={item.viewCount} max={item.maxViews} ui={ui} />
                  </td>
                  <td className={"cellTime" + (soon ? " soon" : "")}>
                    {live ? (
                      <>
                        <Icon name="clock" size={15} />
                        <span>{ui.remaining(item.expiresAt - now)}</span>
                      </>
                    ) : (
                      <span className="dash" aria-label={t.closed}>
                        —
                      </span>
                    )}
                  </td>
                  <td className="arrowCell">
                    <Icon className="rowArrow" name="chevron" size={17} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <div className="emptyList">
          <span className="emptyIcon">
            <Icon name={query ? "search" : "lock"} size={28} />
          </span>
          <h2>{query ? t.nothing : !totals.all ? t.empty : group === "active" ? t.noActive : t.noEnded}</h2>
          {(query || !totals.all) && <p>{query ? t.otherTerm : t.emptyBody}</p>}
          <button className="button soft" onClick={query ? clear : !totals.all ? start : () => setGroup("all")}>
            {query ? t.clear : !totals.all ? t.add : t.seeAll}
          </button>
        </div>
      )}
      {count > pageSize && (
        <nav className="pager" aria-label={t.title}>
          <span aria-live="polite">
            {offset + 1}–{offset + items.length} {t.of} {count}
          </span>
          <button
            className="iconbtn"
            type="button"
            aria-label={t.previousPage}
            title={t.previousPage}
            disabled={!offset}
            onClick={() => changePage(offset - pageSize)}
          >
            <Icon name="chevron" size={18} />
          </button>
          <button
            className="iconbtn"
            type="button"
            aria-label={t.nextPage}
            title={t.nextPage}
            disabled={offset + items.length >= count}
            onClick={() => changePage(offset + pageSize)}
          >
            <Icon name="chevron" size={18} />
          </button>
        </nav>
      )}
    </section>
  );
}
type DetailProps = { ui: Locale; now: number; current?: Item; open: (s: Sheet) => void };
export function Detail({ ui, now, current: item, open }: DetailProps) {
  const { t } = ui;
  if (!item)
    return (
      <div className="emptyDetail">
        <LockArt />
        <p>{t.pick}</p>
      </div>
    );
  const state = status(item, now),
    live = active(item, now);
  const urgent = live && item.expiresAt - now < hour;
  return (
    <div className={"detailContent state-" + state} data-current={item.id} key={item.id}>
      <div className="crest">
        <LockArt />
      </div>
      <div className="detailInfo">
        <div className="aliasLine">
          <h2 dir="auto">{ui.title(item)}</h2>
          <button
            type="button"
            className="iconbtn pencil"
            aria-label={t.edit}
            title={t.edit}
            data-action="edit"
            onClick={() => open("edit")}
          >
            <Icon name="edit" size={16} />
          </button>
        </div>
        <code className="smallId" aria-label={t.id}>
          ID · {item.id}
        </code>
        <Badge value={state} ui={ui} />
      </div>
      <div className="rule" />
      <div className="metrics">
        <div className="datum">
          <div className="term">
            <Icon name="eye" size={17} />
            {t.readsUsed}
          </div>
          <strong>
            {item.viewCount}{" "}
            <span>
              {t.of} {item.maxViews}
            </span>
          </strong>
        </div>
        <div className="meter" aria-hidden="true">
          {Array.from({ length: item.maxViews }, (_, i) => (
            <i key={i} className={i < item.viewCount ? "on" : ""} />
          ))}
        </div>
        {live && (
          <div className={"datum" + (urgent ? " soon" : "")}>
            <div className="term">
              <Icon name="clock" size={17} />
              {t.timeLeft}
            </div>
            <strong>{ui.remaining(item.expiresAt - now)}</strong>
          </div>
        )}
        <div className="datum dates">
          <div className="term">
            <Icon name="calendar" size={17} />
            {t.created}
          </div>
          <time dateTime={new Date(item.createdAt).toISOString()}>{ui.date(item.createdAt, now, true)}</time>
        </div>
        <div className="datum dates">
          <div className="term">
            <Icon
              name={
                live ? "calendar" : state === "expired" ? "clock" : state === "spent" ? "checkCircle" : "block"
              }
              size={17}
            />
            {live ? t.validUntil : t[state]}
          </div>
          <time dateTime={new Date(endDate(item)).toISOString()}>{ui.date(endDate(item), now, true)}</time>
        </div>
      </div>
      {!live && (
        <p className="closedNote">
          <Icon name="info" size={17} />
          {state === "revoked" ? t.removedNote : state === "expired" ? t.expiredNote : t.spentNote}
        </p>
      )}
      <div className="detailActions">
        <button className="button outline" type="button" data-action="preview" onClick={() => open("preview")}>
          <Icon name="eye" size={18} />
          {t.recipient}
        </button>
        {live && (
          <button
            className="button dangerOutline"
            data-action="revoke"
            type="button"
            onClick={() => open("revoke")}
          >
            <Icon name="unlink" size={17} />
            {t.revoke}
          </button>
        )}
      </div>
    </div>
  );
}
