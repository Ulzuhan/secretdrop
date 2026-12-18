import { ToolHeader, SignIn } from "./suite/ToolHeader";
import { Footer } from "./components/footer";
import { readContext, type AppContext } from "./lib/context";
import { StrictMode, useCallback, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/index.css";
import { useI18n } from "./lib/i18n";
import { updateMetadata } from "./lib/metadata";

type Screen = (ctx: AppContext, onSessionLost: () => void) => ReactNode;
type Account = (ctx: AppContext) => ReactNode;

// Go selects the entry module. All decryption and reading code must already
// be available before the visitor can spend a read.
export function mount(screen: Screen, account?: Account) {
  const root = document.getElementById("app");
  if (!root) throw new Error("missing #app root");
  createRoot(root).render(
    <StrictMode>
      <App ctx={readContext(root)} screen={screen} account={account} />
    </StrictMode>,
  );
}

function App({ ctx, screen, account }: { ctx: AppContext; screen: Screen; account?: Account }) {
  const { lang, t } = useI18n();
  useEffect(() => updateMetadata(lang), [lang]);
  const [sessionLost, setSessionLost] = useState(false);
  const onSessionLost = useCallback(() => {
    setSessionLost(true);
    const root = document.getElementById("app");
    if (root) {
      delete root.dataset.email;
      delete root.dataset.panelId;
    }
  }, []);
  const signedIn = Boolean(ctx.email) && !sessionLost;
  return (
    <>
      <button type="button" className="sd-skip" onClick={() => {
        // A #main link would replace the viewer’s decryption key.
        const main = document.querySelector("main");
        if (main) {
          main.tabIndex = -1;
          main.focus();
          main.scrollIntoView({ block: "start" });
        }
      }}>{t("skip")}</button>
      <ToolHeader current="secretdrop" languageNote="" showSwitcher={ctx.footerLinks} signedIn={signedIn}>
        {signedIn && account ? account(ctx) : ctx.page === "landing" ? <SignIn /> : null}
      </ToolHeader>
      {screen(ctx, onSessionLost)}
      <Footer showLinks={ctx.footerLinks} />
    </>
  );
}
