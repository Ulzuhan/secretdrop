import { useEffect, useState } from "react";
import { serverNow } from "../lib/time";
import { retentionMs } from "../dashboard/links";

/** Sincronizar cada respuesta, el próximo vencimiento y la vuelta a la pestaña. */
export function useNow(items: readonly { expiresAt: number; closedAt?: number }[] | null): number {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    if (!items?.length) return;
    let timer: ReturnType<typeof setTimeout>;
    const sync = () => {
      clearTimeout(timer);
      const current = serverNow();
      setNow(current);
      const deadline = items.reduce((min, item) => {
        // La retención también vence sin conexión y sin enlaces activos.
        const next = !item.closedAt && item.expiresAt > current
          ? item.expiresAt
          : (item.closedAt ?? item.expiresAt) + retentionMs;
        return next > current ? Math.min(min, next) : min;
      }, Infinity);
      if (Number.isFinite(deadline)) {
        timer = setTimeout(sync, Math.min(10_000, deadline - current));
      }
    };
    // La primera respuesta puede haber corregido el reloj del dispositivo.
    timer = setTimeout(sync, 0);
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("pageshow", sync);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, [items]);
  return now;
}
