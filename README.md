<div align="center">

  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/brand/crit-symbol-white.svg"/>
    <img src="./docs/brand/crit-symbol.svg" alt="Crit logo" width="150"/>
  </picture>

  ## Crit

  A League of Legends companion that tells you what to fix next game.

  It imports your build in champion select, puts an overlay over the game, and reviews every game you play.

  [![Version](https://img.shields.io/github/v/tag/aledecicco/crit)](https://github.com/aledecicco/crit/releases)
  [![License](https://img.shields.io/github/license/aledecicco/crit)](https://opensource.org/licenses/agpl-3.0)

  <img src="./docs/screenshots/home.webp" width="800"/>
</div>

<br/>


## Motivation

The goal of this project is to make a League companion that is small, has no ads, and helps you improve. Crit is a native app of a few megabytes. It records your games, compares each one with your own usual numbers, and names one thing to work on next.


## Features

Only want builds? Crit imports runes, spells and items in champion select with one click each.

Want to climb? Crit reviews every game and tracks the goal you set.

Here are a few:

<br/>

<div align="center">
    <img src="./docs/screenshots/draft.webp" width="800"/>
    <p>Lock in a champion and import its runes, spells and items with one click each</p>
</div>

<br/>

<div align="center">
    <img src="./docs/screenshots/draft-read.webp" width="800"/>
    <p>See how your pick does against each enemy, with each ally, and at each game length</p>
</div>

<br/>

<div align="center">
    <img src="./docs/screenshots/overlay.webp" width="800"/>
    <p>Six small widgets sit over the game where you drag them</p>
</div>

<br/>

<div align="center">
    <img src="./docs/screenshots/overlay-close.webp" width="600"/>
    <p>They show your gold and CS beside the usual for your champion, and your level beside your lane opponent's</p>
</div>

<br/>

<div align="center">
    <img src="./docs/screenshots/overlay-death.webp" width="600"/>
    <p>While you are dead, the death recap names your killer and the reason. A red warning marks each enemy power spike</p>
</div>

<br/>

<div align="center">
    <img src="./docs/screenshots/live.webp" width="800"/>
    <p>On a second monitor, the live screen keeps a timeline of the game and shows each badge as you earn it</p>
</div>

<br/>

<div align="center">
    <img src="./docs/screenshots/live-board.webp" width="800"/>
    <p>It also shows what each item of your build changes against the enemy team</p>
</div>

<br/>

<div align="center">
    <img src="./docs/screenshots/review.webp" width="800"/>
    <p>After the game you get the result, your focus goal, your badges, and your first clear timed camp by camp</p>
</div>

<br/>

<div align="center">
    <img src="./docs/screenshots/story.webp" width="800"/>
    <p>A gold chart marks every fight and objective, and one line names the thing to work on next</p>
</div>

<br/>

<div align="center">
    <img src="./docs/screenshots/tier-list.webp" width="600"/>
    <p>Browse a tier list by role and rank</p>
</div>

<br/>

<div align="center">
    <img src="./docs/screenshots/champion.webp" width="800"/>
    <p>Open a champion to see your own games on it above its builds</p>
</div>

<br/>

<div align="center">
    <img src="./docs/screenshots/insights.webp" width="600"/>
    <p>Insights reads all your games and shows what wins them, which habits cost you, and where your leads slipped</p>
</div>

<br/>

<div align="center">
    <img src="./docs/screenshots/groups.webp" width="600"/>
    <p>Groups finds the players you keep queuing with and shows your record together</p>
</div>

<br/>

<div align="center">
    <img src="./docs/screenshots/profile.webp" width="600"/>
    <p>Your profile has your rank, your year, your badges and every game you played</p>
</div>

<br/>

<div align="center">
    <img src="./docs/screenshots/patch.webp" width="800"/>
    <p>Patch notes list your champions first, with the win rate Crit predicted for each change beside the win rate the games showed</p>
</div>

<br/>


## Installation

Download the latest release from the [Releases page](https://github.com/aledecicco/crit/releases).


Crit needs the League of Legends client installed. It reads the client and the game through their local APIs.

| Platform    | File                           |
|-------------|--------------------------------|
| **Windows** | `Crit_<version>_x64-setup.exe` |

- **Windows**: if SmartScreen shows "Windows protected your PC", click **More info**, then **Run anyway**.

Crit updates itself. Each new version shows in the app with an **Update and restart** button.

### Building from source

To build it yourself, run `pnpm install` and `pnpm tauri build` in `apps/desktop`. The build requires Node.js, pnpm, Rust, and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for Windows.

The build writes the installer to the `target/release/bundle` directory.

`pnpm shots` retakes every picture on this page from the app running on made-up data.


## Tech Stack

Crit is built with Tauri v2. A Solid and TypeScript frontend runs in a WebView. A Rust backend reads the League client and the game. A Rust server fetches match data from the Riot API.

| Layer                  | Technologies                 |
|------------------------|------------------------------|
| **Desktop shell**      | Tauri v2                     |
| **Frontend**           | TypeScript, Solid 2          |
| **Backend**            | Rust                         |
| **League client**      | LCU and Live Client Data API |
| **Champion data**      | Data Dragon, CommunityDragon |
| **Server**             | axum, SQLite, Riot API       |
| **Build tool**         | Vite                         |
| **Tests**              | Vitest, WebdriverIO          |
| **Linter / formatter** | Biome                        |


## Roadmap

Done so far, and what comes next:

- [x] Champion stats, builds and imports
- [x] Champion select help
- [x] In-game overlay and live screen
- [x] Game review and Insights
- [x] Groups
- [ ] Host the server on Riot's production key
- [ ] Duels between two Crit players
- [ ] Boards of each player's best ranked games
- [ ] Sign in with Riot
- [ ] Highlight clips

<br/>

<sub>Crit isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.</sub>
