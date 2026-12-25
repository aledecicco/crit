// Takes the pictures the README and the website show, from the browser preview (src/preview) and
// its made-up data: `pnpm shots` takes them all, `pnpm shots home overlay` only those named.
// It needs Chrome; `SHOTS_BROWSER` names another Chromium to run.

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import sharp from "sharp";
import { createServer } from "vite";
import { SCENES } from "./scenes.mjs";

const desktop = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repo = resolve(desktop, "../..");

/** The app's own window, as `tauri.conf.json` opens it. */
const WINDOW = { width: 1100, height: 720 };

/** Waits until the page has drawn what it will: its requests answered, its fonts and images in. */
async function settled(page) {
  // A page that keeps asking, or a picture below the fold that never loads, is taken as it stands.
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  for (const frame of page.frames()) {
    await frame.evaluate(async () => {
      await document.fonts.ready;
      const loaded = [...document.images]
        .filter((img) => !img.complete && img.loading !== "lazy")
        .map((img) => new Promise((done) => ["load", "error"].map((e) => img.addEventListener(e, done))));
      await Promise.race([Promise.all(loaded), new Promise((done) => setTimeout(done, 10_000))]);
    });
  }
  await page.waitForTimeout(400);
}

/** One scene's picture, or its frames when it moves, as WebP. */
async function take(browser, origin, scene) {
  const size = scene.size ?? WINDOW;
  const context = await browser.newContext({
    viewport: size,
    deviceScaleFactor: scene.scale ?? 2,
    colorScheme: "dark",
    reducedMotion: scene.frames ? "no-preference" : "reduce",
  });
  const page = await context.newPage();
  // A scene's own page is served from the preview's address, so the widgets in it keep their storage.
  const body = scene.html?.(origin);
  if (body) await page.route("**/stage", (route) => route.fulfill({ contentType: "text/html", body }));
  await page.goto(`${origin}/${body ? "stage" : (scene.url ?? "")}`);
  await settled(page);
  if (scene.steps) {
    await scene.steps(page);
    await settled(page);
  }
  if (scene.at) {
    // The part of the page the scene is about, brought up under the header.
    const top = await scene
      .at(page)
      .first()
      .evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
    await page.evaluate((y) => window.scrollTo(0, y), top - (scene.under ?? 84));
    await settled(page);
  }
  const shot = () => page.screenshot({ clip: scene.clip, animations: scene.frames ? "allow" : "disabled" });
  let image;
  if (scene.frames) {
    const frames = [];
    for (let i = 0; i < scene.frames.count; i++) {
      frames.push(await shot());
      await page.waitForTimeout(scene.frames.every);
    }
    image = sharp(frames, { join: { animated: true } }).webp({
      quality: 70,
      effort: 6,
      loop: 0,
      delay: frames.map((_, i) => (i === frames.length - 1 ? 2000 : (scene.frames.delay ?? scene.frames.every))),
    });
  } else {
    image = sharp(await shot()).webp({ quality: 82, effort: 6 });
  }
  await context.close();
  for (const out of scene.out) {
    const file = resolve(repo, out.file);
    await mkdir(dirname(file), { recursive: true });
    const sized = out.width ? image.clone().resize({ width: out.width }) : image;
    await writeFile(file, await sized.toBuffer());
    console.log(out.file);
  }
}

const asked = process.argv.slice(2);
const unknown = asked.filter((name) => !SCENES.some((s) => s.name === name));
if (unknown.length)
  throw new Error(`No scene called ${unknown.join(", ")}. There are: ${SCENES.map((s) => s.name).join(", ")}`);
const scenes = asked.length ? SCENES.filter((s) => asked.includes(s.name)) : SCENES;

const server = await createServer({ root: desktop, logLevel: "error", server: { port: 0, strictPort: false } });
await server.listen();
const address = server.httpServer?.address();
if (!address || typeof address === "string") throw new Error("The preview did not start.");
const origin = `http://localhost:${address.port}`;
const browser = await chromium.launch(
  process.env.SHOTS_BROWSER ? { executablePath: process.env.SHOTS_BROWSER } : { channel: "chrome" },
);
try {
  for (const scene of scenes) await take(browser, origin, scene);
} finally {
  await browser.close();
  await server.close();
}
