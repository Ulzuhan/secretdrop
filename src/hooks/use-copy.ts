import { useCallback, useEffect, useRef, useState } from "react";
import { copyText } from "../lib/clipboard";

// Ignore delayed permission replies after the content changes or is discarded.
export function useCopy(value: string) {
  const [state, set] = useState<"idle" | "copied" | "failed">("idle");
  const count = useRef(0);
  const busy = useRef(false);
  const invalidate = useCallback(() => {
    count.current++;
    busy.current = false;
  }, []);
  const reset = useCallback(() => {
    invalidate();
    set("idle");
  }, [invalidate]);
  useEffect(() => {
    reset();
    return invalidate;
  }, [value, reset, invalidate]);
  useEffect(() => {
    if (state !== "copied") return;
    const timer = window.setTimeout(reset, 2200);
    return () => clearTimeout(timer);
  }, [state, reset]);
  async function copy() {
    if (busy.current) return;
    busy.current = true;
    const seq = ++count.current;
    const ok = await copyText(value);
    if (seq !== count.current) return;
    busy.current = false;
    set(ok ? "copied" : "failed");
  }
  return { state, copy, reset };
}
