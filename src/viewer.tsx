import { mount } from "./app";
import { Viewer } from "./screens/viewer";
import "./styles/viewer-entry.css";

mount(ctx => <Viewer hosted={ctx.hosted} />);
