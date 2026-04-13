import { render } from "solid-js/web";
import { App } from "./app";
import "./index.css";

const root = document.getElementById("app");

function mountError(error: unknown) {
  if (!root) return;
  const message = error instanceof Error ? `${error.name}: ${error.message}\n${error.stack ?? ""}` : String(error);
  root.textContent = `Pi web failed to render: ${message}`;
}

window.addEventListener("error", (event) => mountError(event.error ?? event.message));
window.addEventListener("unhandledrejection", (event) => mountError(event.reason));

if (root) {
  try {
    render(() => <App />, root);
  } catch (error) {
    mountError(error);
    throw error;
  }
}
