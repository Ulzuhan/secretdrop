import { useState, useEffect, useMemo, useRef } from "react";
import { useI18n } from "../lib/i18n";
import { Retention } from "../components/retention";
import { deliveryText } from "../delivery/copy";
import { Composer } from "../components/composer";
import { ShareResult } from "../components/share-result";
import { Vault, Detail } from "../components/vault";
import { ConfirmRevocation, Discard, EditAlias, Preview } from "../dashboard/actions";
import { Dialog, useSheets, type Sheet } from "../dashboard/dialog";
import { useLinks } from "../dashboard/use-links";
import { useCreator } from "../dashboard/use-creator";
import { active, filterLinks, pageOf, type Group, type Item, type Order } from "../dashboard/links";
import { translate } from "../dashboard/copy";
import { Icon } from "../ui/icons";

const media = window.matchMedia("(max-width: 929px)");

export function Tool({ hosted, onSessionLost }: { hosted: boolean; onSessionLost: () => void }) {
  const { lang, t: common } = useI18n();
  const ui = useMemo(() => translate(lang), [lang]);
  const { t } = ui;
  const links = useLinks(onSessionLost);
  const { now, lost, items } = links;
  const [selected, choose] = useState("");
  const [group, setGroup] = useState<Group>("all");
  const [order, setOrder] = useState<Order>("sortNew");
  const [query, setQuery] = useState("");
  const [small, narrow] = useState(media.matches);
  const { stack, open, close, isCurrent } = useSheets();
  const find = useRef<HTMLInputElement>(null);
  const [note, notify] = useState<"aliasSaved" | "revokeDone" | "unavailable">();
  const creator = useCreator(links, (id) => {
    choose(id);
    setGroup("all");
    setQuery("");
    setOrder("sortNew");
  });
  const { clear } = creator;
  const createdId = creator.result && creator.result !== "inactive" ? creator.result.id : "";
  const creating = stack.some((s) => s.mode === "create");
  useEffect(() => {
    if (!creating) clear();
  }, [creating, clear]);
  useEffect(() => {
    if (!note) return;
    const timer = window.setTimeout(() => notify(undefined), 3300);
    return () => window.clearTimeout(timer);
  }, [note]);
  useEffect(() => {
    const size = () => narrow(media.matches);
    media.addEventListener("change", size);
    const shortcut = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        !e.metaKey &&
        !e.altKey &&
        !e.ctrlKey &&
        !document.querySelector("dialog[open],details[open]:not(.retention)") &&
        !(e.target instanceof HTMLInputElement)
      ) {
        e.preventDefault();
        find.current?.focus();
      }
    };
    document.addEventListener("keydown", shortcut);
    return () => {
      media.removeEventListener("change", size);
      document.removeEventListener("keydown", shortcut);
    };
  }, []);
  const shown = useMemo(
    () => filterLinks(items ?? [], query, group, order, now),
    [items, query, group, order, now],
  );
  const totalActive = items?.filter((s) => active(s, now)).length ?? 0;
  const totals = { all: items?.length ?? 0, active: totalActive, ended: (items?.length ?? 0) - totalActive };
  const { chosen, rows, offset } = pageOf(shown, selected);
  const show = (mode: Sheet, id?: string) => {
    notify(undefined);
    open(mode, id);
  };
  const pick = (s: Item) => {
    choose(s.id);
    if (small) show("detail", s.id);
  };
  const start = () => show("create");
  const dismiss = () => close();
  const confirm = async (id: string) => {
    const result = await links.revoke(id);
    if (!isCurrent()) return;
    if (result === "error" || result === "rate") return result;
    if (result) {
      if (group === "active") setGroup("ended");
      choose(id);
      notify(result === "revoked" ? "revokeDone" : "unavailable");
      dismiss();
    }
  };
  const toast = note && (
    <div className="toast" role="status">
      <Icon name={note === "unavailable" ? "info" : "checkCircle"} size={19} />
      {t[note]}
    </div>
  );
  const privacy = (
    <p className="privacy">
      <Icon name="shield" size={16} />
      {t.private}
    </p>
  );
  if (lost)
    return (
      <main className="container dashboard">
        <section className="panel emptyList">
          <Icon name="lock" size={32} />
          <h1>{t.title}</h1>
          <p role="alert">{t.accountLost}</p>
          <a href="/" className="btn primary">
            {t.reopen}
          </a>
        </section>
      </main>
    );
  return (
    <main className="container dashboard">
      <div className="pageTitle">
        <div>
          <h1>{t.title}</h1>
          <p>{t.intro}</p>
        </div>
        <button type="button" className="button primary create" data-action="new" onClick={start}>
          <Icon name="plus" size={19} />
          {t.add}
        </button>
      </div>
      {links.error && (
        <div className="syncError" role="alert">
          <Icon name="alert" size={18} />
          <p>{common("listError")}</p>
          <button
            type="button"
            className="button outline"
            disabled={links.refreshing}
            onClick={() => void links.refresh()}
          >
            {common("refresh")}
          </button>
        </div>
      )}
      {!items && !links.error && (
        <p className="loadingLinks" role="status">
          {common("loadingList")}
        </p>
      )}
      {items && (
        <>
          <div className="workspace">
            <Vault
              ui={ui}
              now={now}
              items={rows}
              offset={offset}
              count={shown.length}
              page={(start) => choose(shown[start].id)}
              current={small ? undefined : chosen}
              group={group}
              setGroup={(g) => {
                setGroup(g);
                choose("");
              }}
              query={query}
              setQuery={(q) => {
                setQuery(q);
                choose("");
              }}
              totals={totals}
              select={pick}
              start={start}
              order={order}
              sort={(o) => {
                setOrder(o);
                choose("");
              }}
              find={find}
              refresh={() => void links.refresh()}
              refreshing={links.refreshing}
            />
            {!small && (
              <aside className="inspector" aria-label={t.details}>
                <div className="details panel">
                  <Detail ui={ui} current={chosen} now={now} open={(mode) => show(mode, chosen?.id)} />
                </div>
                {privacy}
              </aside>
            )}
          </div>
          <div className="historyHint">
            <span>
              <Icon name="clock" size={15} />
              {t.history}
            </span>
            <button
              type="button"
              data-action="reload"
              disabled={links.refreshing}
              onClick={() => void links.refresh()}
            >
              <Icon name="refresh" size={16} className={links.refreshing ? "spin" : ""} />
              {common("refresh")}
            </button>
          </div>
        </>
      )}
      <Retention hosted={hosted} />
      {!stack.length && toast}
      {stack.map(({ mode, id }, i) => {
        const item = items?.find((x) => x.id === id);
        const labels: Record<Sheet, string> = {
          detail: t.details,
          preview: t.recipient,
          create: creator.result ? deliveryText(lang).linkTitle : t.add,
          edit: t.edit,
          revoke: t.revokeTitle,
          discard: t.discardTitle,
        };
        const busy = (mode === "revoke" && links.pending === id) || (mode === "create" && creator.encrypting);
        const requestClose = () => (mode === "create" && creator.dirty ? show("discard") : dismiss());
        const unavailable = mode !== "create" && mode !== "discard" && mode !== "preview" && !item;
        return (
          <Dialog key={mode} mode={mode} ui={ui} label={labels[mode]} onClose={requestClose} busy={busy}>
            {unavailable && (
              <div className="flowInner">
                <p>{t.unavailable}</p>
                <button className="button outline" onClick={dismiss}>
                  {t.close}
                </button>
              </div>
            )}
            {mode === "detail" && item && (
              <>
                <Detail ui={ui} now={now} current={item} open={(type) => show(type, id)} />
                {privacy}
              </>
            )}
            {mode === "preview" && <Preview ui={ui} now={now} item={item} dismiss={dismiss} />}
            {mode === "revoke" && item && (
              <ConfirmRevocation
                ui={ui}
                now={now}
                item={item}
                dismiss={dismiss}
                busy={busy}
                waiting={!!links.pending}
                revoke={() => confirm(item.id)}
              />
            )}
            {mode === "edit" && item && (
              <EditAlias
                ui={ui}
                item={item}
                dismiss={dismiss}
                save={(label) => {
                  links.setAlias(item.id, label);
                  choose(item.id);
                  setQuery("");
                  dismiss();
                  notify("aliasSaved");
                }}
              />
            )}
            {mode === "discard" && (
              <Discard ui={ui} retry={!!creator.retryUntil} dismiss={dismiss} confirm={() => close(2)} />
            )}
            {mode === "create" &&
              (creator.result ? (
                <ShareResult
                  secret={creator.result}
                  current={items?.find((s) => s.id === createdId)}
                  now={now}
                  onRevoke={(id) => show("revoke", id)}
                  ui={ui}
                  onDone={dismiss}
                  onReset={() => {
                    clear();
                    requestAnimationFrame(() => document.getElementById("secret")?.focus());
                  }}
                  onInactive={creator.onInactive}
                />
              ) : (
                <Composer ui={ui} {...creator.props} />
              ))}
            {i === stack.length - 1 && mode === "detail" && toast}
          </Dialog>
        );
      })}
    </main>
  );
}
