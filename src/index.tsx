/* @refresh reload */
import { render } from "@solidjs/web";

// Pixi generates shader code at runtime unless this is loaded; it lets the
// app run under a Content-Security-Policy without 'unsafe-eval'.
import "pixi.js/unsafe-eval";
import "./index.css";
import "./store/theme";
import App from "./App";

const root = document.getElementById("root");

if (import.meta.env.DEV && !(root instanceof HTMLElement)) {
  throw new Error(
    "Root element not found. Did you forget to add it to your index.html? Or maybe the id attribute got misspelled?"
  );
}

render(() => <App />, root!);
