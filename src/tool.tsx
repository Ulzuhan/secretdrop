import { mount } from "./app";
import { AccountMenu } from "./components/account-menu";
import { Tool } from "./screens/tool";
import "./styles/tool-entry.css";

mount(
  (ctx, onSessionLost) => <Tool hosted={ctx.hosted} onSessionLost={onSessionLost} />,
  ctx => <AccountMenu email={ctx.email} accountUrl={ctx.accountUrl} />,
);
