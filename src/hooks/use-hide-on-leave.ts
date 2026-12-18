import { useEffectEvent, useLayoutEffect } from "react";
import { flushSync } from "react-dom";

// Commit the visual curtain before the visibility event returns. A background
// tab can be suspended before the next scheduled React update.
export function useHideOnLeave(conceal: () => void) {
  const hide = useEffectEvent(conceal);
  useLayoutEffect(() => {
    function onVisibility() {
      if (document.hidden) flushSync(hide);
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);
}
