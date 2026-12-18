import { mount } from "./app";
import { Landing } from "./screens/landing";
import { NotFound } from "./screens/not-found";
import "./styles/landing.css";
import "./styles/viewer.css";

mount(ctx => ctx.page === "notfound" ? <NotFound /> : (
  <Landing hosted={ctx.hosted} enrollUrl={ctx.enrollUrl} sessionUrl={ctx.sessionUrl} />
));
