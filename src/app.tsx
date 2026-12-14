import { ToolHeader, SignIn } from "./suite/ToolHeader";
import { AccountMenu } from "./components/account-menu";
import { Footer } from "./components/footer";
import type { AppContext } from "./lib/context";
import { Landing } from "./screens/landing";
import { NotFound } from "./screens/not-found";
import { Tool } from "./screens/tool";
import { Viewer } from "./screens/viewer";
import { Backdrop } from "./ui/backdrop";

export function App({ ctx }: { ctx: AppContext }) {
  const signedIn = Boolean(ctx.email);
  return (
    <>
      <Backdrop />
      <ToolHeader current="secretdrop" showSwitcher={ctx.footerLinks} signedIn={signedIn}>
        {ctx.page === "tool" && ctx.email ? (
          <AccountMenu email={ctx.email} accountUrl={ctx.accountUrl} />
        ) : ctx.page === "landing" ? (
          <SignIn />
        ) : null}
      </ToolHeader>
      {ctx.page === "viewer" ? (
        <Viewer />
      ) : ctx.page === "notfound" ? (
        <NotFound />
      ) : ctx.page === "tool" ? (
        <Tool />
      ) : (
        <Landing enrollUrl={ctx.enrollUrl} sessionUrl={ctx.sessionUrl} />
      )}
      <Footer showLinks={ctx.footerLinks} />
    </>
  );
}
