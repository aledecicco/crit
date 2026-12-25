// The scenes `shots.mjs` takes. Each opens the browser preview (src/preview) on one of its made-up
// situations and writes a picture to each file in `out`. A scene may take `steps` first, bring a
// part of the page up under the header (`at`), be another `size` than the app's window, or move
// (`frames`).

const readme = (name) => ({ file: `docs/screenshots/${name}.webp` });
const site = (name) => ({ file: `site/img/${name}.webp` });
const heading = (name) => (page) => page.getByRole("heading", { name });

/** The website's pictures: its four screens, at the size its pages show them. */
const SITE = { size: { width: 1440, height: 900 }, scale: 1 };

/**
 * The overlay as it stands in game: each widget's own page, where a player might put it, over a
 * picture of the game (`shots/*.webp`, 16 by 9, with the chat and the other players' names blurred).
 * `glow` is where the skill glow's window stands in that picture.
 */
const overlay = (game, widgets, glow) => (origin) =>
  `<!doctype html>
<style>
  html, body { margin: 0; height: 100%; overflow: hidden; background: #000; }
  img { position: absolute; inset: 0; width: 100%; height: 100%; }
  iframe { position: absolute; width: 220px; border: 0; background: transparent; color-scheme: dark; }
</style>
<img src="${origin}/shots/${game}" alt="" />
${glow ? `<iframe src="${origin}/?window=glow" style="left: ${glow.x}px; top: ${glow.y}px; width: ${glow.size}px; height: ${glow.size}px"></iframe>` : ""}
${widgets
  .map(
    (w) =>
      `<iframe src="${origin}/?window=overlay-${w.widget}${w.query ?? ""}" style="left: ${w.x}px; top: ${w.y}px; height: ${w.height}px"></iframe>`,
  )
  .join("\n")}`;

/**
 * A 2560 by 1440 screen, the size of the game's pictures, with each widget where a player left it:
 * down the right edge, as `settings.json` keeps them, in physical pixels.
 */
const SCREEN = { size: { width: 2560, height: 1440 }, scale: 1 };
const PLACED = [
  { widget: "pace", x: 2314, y: 131, height: 179 },
  { widget: "lane", x: 2321, y: 541, height: 90 },
  { widget: "jungle", x: 2322, y: 639, height: 47 },
  { widget: "build", x: 2323, y: 695, height: 228 },
  { widget: "death", x: 2310, y: 990, height: 206 },
  { widget: "spikes", x: 2299, y: 1204, height: 148 },
];
/** The right edge of that screen, close enough to read the widgets. */
const edge = (y) => ({ x: 1600, y, width: 960, height: 540 });

const HOME = "?form=steady";
const DRAFT = "?phase=draft&stage=locked";
const GAME = "?phase=game&at=1165";
const AFTER = "?phase=after";
/** Opens Lee Sin's page from the tier list. */
const leeSin = (page) => page.getByText("Lee Sin").first().click();

export const SCENES = [
  { name: "home", url: HOME, out: [readme("home")] },
  { name: "draft", url: DRAFT, out: [readme("draft")] },
  { name: "draft-read", url: DRAFT, at: heading(/in this draft/i), out: [readme("draft-read")] },
  {
    name: "overlay",
    html: overlay(
      "game.webp",
      PLACED.filter((w) => w.widget !== "death"),
      { x: 1065, y: 1308, size: 76 },
    ),
    ...SCREEN,
    out: [readme("overlay"), { ...site("overlay"), width: 1440 }],
  },
  {
    name: "overlay-close",
    html: overlay(
      "game.webp",
      PLACED.filter((w) => w.widget !== "death"),
    ),
    ...SCREEN,
    clip: edge(110),
    out: [readme("overlay-close"), site("overlay-close")],
  },
  {
    name: "overlay-death",
    html: overlay(
      "game-dead.webp",
      PLACED.map((w) => ({ ...w, query: "&dead=1" })),
    ),
    ...SCREEN,
    clip: edge(890),
    out: [readme("overlay-death")],
  },
  {
    name: "live",
    url: "?phase=game&at=1148&speed=3",
    scale: 1,
    at: heading("Timeline"),
    under: 330,
    frames: { count: 26, every: 500 },
    out: [readme("live")],
  },
  { name: "live-board", url: GAME, at: heading("Timeline"), out: [readme("live-board")] },
  { name: "review", url: AFTER, out: [readme("review")] },
  { name: "story", url: AFTER, at: heading(/how the game went/i), out: [readme("story")] },
  { name: "tier-list", url: "?view=champions", out: [readme("tier-list")] },
  { name: "champion", url: "?view=champions", steps: leeSin, at: heading(/^your lee sin/i), out: [readme("champion")] },
  { name: "insights", url: "?view=insights", out: [readme("insights")] },
  { name: "groups", url: "?view=groups", out: [readme("groups")] },
  { name: "profile", url: "?view=profile", out: [readme("profile")] },
  { name: "patch", url: "?view=patch-notes", out: [readme("patch")] },
  { name: "site-home", url: HOME, ...SITE, out: [site("home")] },
  { name: "site-draft", url: DRAFT, ...SITE, out: [site("draft")] },
  { name: "site-game", url: GAME, ...SITE, out: [site("game")] },
  { name: "site-after", url: AFTER, ...SITE, out: [site("after")] },
  { name: "site-story", url: AFTER, ...SITE, at: heading(/how the game went/i), out: [site("story")] },
  { name: "site-insights", url: "?view=insights", ...SITE, out: [site("insights")] },
  {
    name: "site-champion",
    url: "?view=champions",
    ...SITE,
    steps: leeSin,
    at: heading(/^your lee sin/i),
    out: [site("champion")],
  },
];
