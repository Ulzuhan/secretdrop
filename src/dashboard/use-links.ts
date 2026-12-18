import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ApiError, listSecrets, revokeLink, type SecretSummary } from "../lib/api";
import { useNow } from "../hooks/use-now";
import { keepLabels, loadLabels, saveLabels } from "./aliases";
import { decorate, mergeRecords, stillListed } from "./links";

export function useLinks(onSessionLost: () => void) {
  const [records, setRecords] = useState<SecretSummary[] | null>(null);
  const [labels, setLabels] = useState(loadLabels);
  const [error, showError] = useState(false);
  const [lost, setLost] = useState(false);
  const [refreshing, showProgress] = useState(false);
  const current = useRef<AbortController | null>(null);
  const removal = useRef<AbortController | null>(null);
  const stopped = useRef(false);
  const invalid = useRef(false);
  const now = useNow(records);

  useEffect(() => {
    saveLabels(labels);
  }, [labels]);

  const setAlias = useCallback((id: string, label: string) => {
    if (stopped.current || invalid.current) return;
    setLabels((prev) => {
      const next = { ...prev };
      if (label.trim()) next[id] = label.trim();
      else delete next[id];
      return next;
    });
  }, []);

  const stopRead = useCallback(() => {
    current.current?.abort();
    current.current = null;
  }, []);
  const expireSession = useCallback(() => {
    invalid.current = true;
    stopRead();
    removal.current?.abort();
    setRecords(null);
    showProgress(false);
    saveLabels({});
    setLabels({});
    setLost(true);
    onSessionLost();
  }, [stopRead, onSessionLost]);

  const refresh = useCallback(
    async (silent = false) => {
      if (stopped.current || invalid.current) return;
      stopRead();
      const request = new AbortController();
      current.current = request;
      if (!silent) showProgress(true);
      const timeout = window.setTimeout(() => request.abort(), 8000);
      try {
        const result = await listSecrets(request.signal);
        if (current.current !== request) return;
        setRecords((prev) => mergeRecords(prev ?? [], result.items, result.now));
        showError(false);
      } catch (e) {
        if (current.current !== request) return;
        if (e instanceof ApiError && e.status === 401) expireSession();
        else showError(true);
      } finally {
        clearTimeout(timeout);
        if (current.current === request) {
          current.current = null;
          showProgress(false);
        }
      }
    },
    [stopRead, expireSession],
  );

  const [pending, setPending] = useState("");
  const revoke = useCallback(
    async (id: string) => {
      if (removal.current || invalid.current || stopped.current) return;
      const request = new AbortController();
      removal.current = request;
      setPending(id);
      const timer = window.setTimeout(() => request.abort(), 12000);
      try {
        const receipt = await revokeLink(id, request.signal);
        if (removal.current !== request) return;
        stopRead();
        setRecords((prev) => prev?.map((row) => (row.id === id ? receipt : row)) ?? null);
        return "revoked" as const;
      } catch (e) {
        if (removal.current !== request) return;
        if (e instanceof ApiError) {
          if (e.status === 401) {
            expireSession();
            return;
          }
          if (e.status === 410 || e.status === 404) return "unavailable" as const;
          if (e.status === 429) return "rate" as const;
        }
        return "error" as const;
      } finally {
        clearTimeout(timer);
        if (removal.current === request) {
          removal.current = null;
          setPending("");
          void refresh(true);
        }
      }
    },
    [expireSession, refresh, stopRead],
  );

  // Sólo descartar etiquetas huérfanas a partir de una instantánea válida.
  // Una creación cuya confirmación acaba de llegar espera su primer listado.
  const queued = useRef("");
  const created = useCallback(
    (id: string, alias: string) => {
      queued.current = id;
      setAlias(id, alias);
      void refresh(true);
    },
    [refresh, setAlias],
  );
  useEffect(() => {
    if (!records) return;
    if (queued.current && !records.some((s) => s.id === queued.current)) return;
    queued.current = "";
    setLabels((prev) => {
      const next = keepLabels(prev, records);
      return Object.keys(next).length === Object.keys(prev).length ? prev : next;
    });
  }, [records]);

  useEffect(() => {
    stopped.current = false;
    const kickoff = window.setTimeout(() => void refresh(true), 0);
    const poll = () => {
      if (document.visibilityState === "visible" && !current.current) void refresh(true);
    };
    const interval = window.setInterval(poll, 10_000);
    const stop = () => {
      stopped.current = true;
      stopRead();
      removal.current?.abort();
      removal.current = null;
    };
    const leave = () => {
      stop();
      flushSync(() => {
        setRecords(null);
        setPending("");
        showProgress(false);
      });
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) {
        stopped.current = false;
        void refresh(true);
      }
    };
    document.addEventListener("visibilitychange", poll);
    window.addEventListener("focus", poll);
    window.addEventListener("online", poll);
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", restore);
    return () => {
      clearTimeout(kickoff);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", poll);
      window.removeEventListener("focus", poll);
      window.removeEventListener("online", poll);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", restore);
      stop();
    };
  }, [refresh, stopRead]);
  const items = useMemo(
    () => records?.filter((s) => stillListed(s, now)).map((s) => decorate(s, labels[s.id])) ?? null,
    [records, labels, now],
  );
  return {
    records,
    items,
    now,
    refresh,
    refreshing,
    error,
    lost,
    expireSession,
    created,
    revoke,
    pending,
    setAlias,
  };
}
