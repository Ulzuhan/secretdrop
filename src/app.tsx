import { ToolHeader, SignIn } from "./suite/ToolHeader";
import { AccountMenu } from "./components/account-menu";
import { Footer } from "./components/footer";
import type { AppContext } from "./lib/context";
import { Landing } from "./screens/landing";
import { NotFound } from "./screens/not-found";
import { Tool } from "./screens/tool";
import { Viewer } from "./screens/viewer";
import { useEffect } from "react";
import { useI18n } from "./lib/i18n";

export function App({ ctx }: { ctx: AppContext }) {
  const { lang, t } = useI18n();
  const title = t(ctx.page);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = title + " · SecretDrop";
  }, [lang, title]);
  const signedIn = Boolean(ctx.email);
  return (
    <>
      <ToolHeader current="secretdrop" languageNote="" showSwitcher={ctx.footerLinks} signedIn={signedIn}>
        {ctx.page === "tool" && ctx.email ? (
          <AccountMenu email={ctx.email} accountUrl={ctx.accountUrl} />
        ) : ctx.page === "landing" ? (
          <SignIn />
        ) : null}
      </ToolHeader>
      {ctx.page === "viewer" ? (
        <Viewer hosted={ctx.hosted} />
      ) : ctx.page === "notfound" ? (
        <NotFound />
      ) : ctx.page === "tool" ? (
        <Tool hosted={ctx.hosted} />
      ) : (
        <Landing hosted={ctx.hosted} enrollUrl={ctx.enrollUrl} sessionUrl={ctx.sessionUrl} />
      )}
      <Footer showLinks={ctx.footerLinks} />
    </>
  );
}
