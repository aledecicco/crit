import { render } from "@solidjs/web";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { openConstruction } from "./construction";
import { WIDGETS, type Widget } from "./widgets";
import "./styles.css";

// `pnpm dev` in a plain browser has no Tauri shell: fill it with made-up data (src/preview).
if (import.meta.env.DEV && !("__TAURI_INTERNALS__" in window)) {
  await (await import("./preview/mock")).installPreview();
  // `?construction=0` opens what is under construction, on the preview's made-up data.
  if (new URLSearchParams(location.search).get("construction") === "0") openConstruction();
}

// An error nothing caught can leave the window standing still, which looks like Crit working. Say
// so once, in plain markup that needs nothing of the app, with the way back; the reason is in the log.
function stopped() {
  if (document.querySelector(".stopped")) return;
  const bar = document.createElement("div");
  bar.className = "toasts stopped";
  bar.innerHTML =
    '<p class="toast failed" role="alert"><b>Stopped</b><span>Crit ran into a problem.<button type="button" class="link">Reload</button></span></p>';
  bar.querySelector("button")?.addEventListener("click", () => location.reload());
  document.body.append(bar);
}

const root = document.getElementById("root");
if (!root) throw new Error("index.html is missing #root");
// The overlay's widgets and the glow load the same page, each in its own window, and each loads
// only its own code: a widget over the game never reads the app's.
const label = getCurrentWindow().label;
const widget = (Object.keys(WIDGETS) as Widget[]).find((w) => label === `overlay-${w}`);
if (widget) {
  document.documentElement.classList.add("overlay-window");
  const { Overlay } = await import("./Overlay");
  render(() => <Overlay widget={widget} />, root);
} else if (label === "glow") {
  document.documentElement.classList.add("glow-window");
  const { Glow } = await import("./Glow");
  render(() => <Glow />, root);
} else {
  // Only the app's own window says so: nothing is ever put over the game for it.
  window.addEventListener("error", (e) => e.error && stopped());
  const { App } = await import("./App");
  render(() => <App />, root);
}
