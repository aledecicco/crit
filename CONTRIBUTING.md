# Contributing

## Introduction

First off, thank you for considering contributing to Crit.

Following these guidelines helps to communicate that you respect the time of the developers managing and developing this open source project. In return, they should reciprocate that respect in addressing your issue, assessing changes, and helping you finalize your pull requests.

Crit is an open source project and we love to receive contributions from our community. There are many ways to contribute, from improving the documentation, submitting bug reports and feature requests or writing code which can be incorporated into Crit itself.

Please don't use the issue tracker for questions about League of Legends itself or about your Riot account. [Riot's support](https://support-leagueoflegends.riotgames.com) is the place for those.

## Ground Rules

Responsibilities:

- Every change has to fit Riot's [developer policies](https://developer.riotgames.com/policies/general): nothing that reads game memory, identifies players the game hides, estimates MMR, shows what a player could not see in game, or acts in the League client without a click.
- Never commit a Riot API key, a recording of a real game, or another player's name.
- Create issues for any major changes and enhancements that you wish to make. Discuss things transparently and get community feedback.
- A change to behaviour or to the interface updates [PRODUCT.md](PRODUCT.md) and the design system in the same pull request: [DESIGN.md](DESIGN.md) holds its tokens and a map, and [.impeccable/design-full.md](.impeccable/design-full.md) the full text.
- Be welcoming to newcomers and encourage diverse new contributors from all backgrounds. See the [Code of Conduct](CODE_OF_CONDUCT.md).

## Your First Contribution

Working on your first Pull Request? You can learn how from this free series, [How to Contribute to an Open Source Project on GitHub](https://egghead.io/series/how-to-contribute-to-an-open-source-project-on-github).

At this point, you're ready to make your changes! Feel free to ask for help; everyone is a beginner at first.

## Getting started

For something that is bigger than a one or two line fix:

1. Create your own fork of the code.
2. Do the changes in your fork. [Development](#development) has the setup.
3. Be sure the checks CI runs pass: formatting, lints, tests with coverage, and `scripts/check-policy.sh`.
4. Send a pull request.

Contributions are licensed under [AGPL-3.0](LICENSE), like the rest of Crit. There is no contributor licence agreement to sign.

Small contributions such as fixing spelling errors can be sent as a pull request without an issue first.

## Development

You need Rust 1.100, Node 26 and pnpm 12. The app builds and runs on Linux for UI work, but League itself, and so champion select and the overlay, only run on Windows.

```bash
cd apps/desktop
pnpm install
pnpm tauri dev
```

Set `CRIT_STATS_URL` to point the app at a stats server.

`pnpm dev` runs the UI alone in a browser, on made-up data. The comment at the top of `src/preview/mock.ts` lists the situations it can open on.

Checks, the same ones CI runs:

```bash
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo llvm-cov --workspace --fail-under-lines 90
cd apps/desktop && pnpm lint && pnpm coverage
```

The `e2e` job runs end-to-end tests (`apps/desktop/e2e`) against a debug Windows build through tauri-driver and msedgedriver. Locally, set `CRIT_APP`, `TAURI_DRIVER` and `MSEDGEDRIVER` and run `pnpm e2e`.

| Path | What it holds |
|---|---|
| `apps/desktop/src` | The Solid UI |
| `apps/desktop/src-tauri` | The Rust core: Data Dragon, stats source, commands |
| `apps/server` | The Crit server: holds the Riot API key, serves profiles, crawls ranked games for stats, builds, pace and matchups |
| `crates/crit-types` | Wire types shared by the app and the server |
| `crates/lcu` | Reading the League client and the live game API |
| `tools/kit-survey` | Reads every champion's abilities for a patch and reports what Crit could work out |
| `docs` | The brand, the README's pictures, and the Riot application |
| `site` | The website: one page, plus the privacy policy and terms built from `PRIVACY.md` and `TERMS.md` by `site/build.py` |
| `crates/crit-model` | The game's own rules as math: how resists reduce damage, how stats grow with level |
| `tools/lcu-recorder` | Records what the League client and the game answer, for fixtures |
| `apps/desktop/e2e` | The end-to-end tests |
| `apps/desktop/shots` | The scenes `pnpm shots` takes for the README and the website |
| `scripts` | The policy and path checks, the fixture recorders, `ship.sh`, and `crit-dev`, which runs Crit on your development key |

### Pictures

The README's and the website's pictures come from that browser preview. After a change to a screen they show, take them again and commit them:

```bash
cd apps/desktop
pnpm shots            # all of them
pnpm shots home draft # only those named
```

It needs Chrome; `SHOTS_BROWSER` names another Chromium to run. `shots/scenes.mjs` lists the scenes. The overlay's scenes stand the widgets over `shots/game.webp` and `shots/game-dead.webp`, two pictures of a real game with the chat and the other players' names blurred, each widget where `PLACED` in `shots/scenes.mjs` puts it.

### When a patch lands

Nothing needs doing by hand. The app and the server read Riot's data for the current patch: champions, items and tooltips from Data Dragon, and each champion's ability formulas from the game's own files as CommunityDragon unpacks them (the patch's folder, or `latest` until that folder exists). The math in `crates/crit-model` holds no number of any champion or item, only the game's own rules, such as how resists reduce damage and how stats grow with level.

The shape of Riot's files can change without notice. `tools/kit-survey` reads every champion's abilities the way Crit does. It reports how many it could work out, which ones it could not, and any damage number worth a look:

```bash
cargo run -p kit-survey
```

Pass a patch, such as `16.24`, to survey an older one. The `kits` workflow runs the survey every day and fails when Crit works out fewer than 80% of the abilities that state damage. A patch that breaks the reading then shows up as a failed run, not as wrong numbers in the app. When a file cannot be read, the app shows what it showed before it counted abilities.

The test fixtures are recorded once and do not need a refresh each patch. `scripts/ddragon-fixture.sh` records Data Dragon's files, and `crates/crit-model/fixtures` holds three champions' files cut down to what the model reads.

### Run Crit with your development key

Until Crit has a production key, its server runs on your own PC with your Riot development key. One script starts the server and opens the installed Crit against it. Every feature that needs the server then works, except the ones under construction.

1. Sign in at [developer.riotgames.com](https://developer.riotgames.com) and copy your development key, which starts with `RGAPI-`. The key expires 24 hours after you make it, so click **Regenerate API Key** each day you play.
2. On the PC you play on, open the latest [`ci` run on `main`](https://github.com/aledecicco/crit/actions/workflows/ci.yml?query=branch%3Amain), download the `crit-server-windows` artifact, and unzip it into one folder. It holds `crit-server.exe`, `crit-dev.ps1` and `crit-dev.cmd`.
3. Double-click `crit-dev.cmd`, and paste the key when it asks. The key stays hidden as you paste it.

The script starts the server, closes Crit if it is open, and opens Crit against the server. It asks before it closes Crit, and it refuses while a game runs. Keep the window open while you play. Closing it, or pressing Ctrl+C, stops the server.

- The key stays in memory and goes only into the server's environment. Nothing shows, logs or saves it.
- The server listens on `127.0.0.1:8787`, so no other computer can reach it.
- The server crawls ranked games on the platform your League client is signed in to, and asks for one when League is closed. To pick one yourself, run `.\crit-dev.cmd -Region LA2` in a terminal in that folder.
- Crawled games stay in `%LOCALAPPDATA%\Crit\dev\crit.db` between runs. Stats and builds fill in as the crawler stores games, at most about 1,000 an hour on a development key.
- When the server's log says that Riot refused the key, the key expired. Regenerate it and run the script again.

On Linux or macOS, `scripts/crit-dev.sh [platform]` does the same from a checkout. It builds the server and runs `pnpm tauri dev` against it.

## How to report a bug

If you find a security vulnerability, do NOT open an issue. Follow [SECURITY.md](SECURITY.md) instead.

When filing an issue, make sure to answer these five questions:

1. What version of Crit are you using? The log says it each time Crit starts.
2. What version of Windows are you using?
3. What did you do?
4. What did you expect to see?
5. What did you see instead?

`crit.log` is in `%LOCALAPPDATA%\io.github.aledecicco.crit\logs` and holds no player names. Attach it.

## How to suggest a feature or enhancement

Crit's philosophy is in [PRODUCT.md](PRODUCT.md): plain and true numbers, quiet in the moment, the player decides, and inside Riot's rules.

If you find yourself wishing for a feature that doesn't exist in Crit, you are probably not alone. Open an issue on our issues list on GitHub which describes the feature you would like to see, why you need it, and how it should work.

## Code review process

Every change lands through a pull request, and the `frontend`, `rust` and `build` checks must pass before it merges. After feedback has been given we expect responses within two weeks. After two weeks we may close the pull request if it isn't showing any activity.

This guide follows the [contributing template](https://github.com/nayafia/contributing-template) by Nadia Eghbal, with wording from the projects it cites.
