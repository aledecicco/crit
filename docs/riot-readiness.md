# Ready for Riot: what is left

What stands between Crit as it is on 2026-12-31 (v0.29.2) and a production key application Riot is likely to approve. Checked against Riot's [general policies](https://developer.riotgames.com/policies/general) (updated 2025-05-29), the [API terms](https://developer.riotgames.com/terms), the [League of Legends docs](https://developer.riotgames.com/docs/lol), the [Developer Portal docs](https://developer.riotgames.com/docs/portal) and Riot's [December 2026 developer update](https://developer.riotgames.com/devrel-update-december-2026.html), read on 2026-12-30.

Riot judges two things: whether the use case is approved, and whether the developer shows they will deliver it. The lists below are ordered by how much each item threatens one of the two.

## 0. Why now, and why our own key

- **There is no other source.** Riot's terms forbid a key holder from selling or passing on API access or its data, and the policies ask products to ingest from Riot's supported services. The stats APIs on sale are scrapers of other sites, and the esports feeds cover pro games only. Crit's own key and crawler are the only allowed route (looked into on 2026-12-30).
- **The queue is the long part.** Riot's December 2026 update reports a four-digit backlog of key requests, with some waits over 12 months. Every week before the application goes in is added to that wait, so apply as soon as section 1 is done, and leave polish for the wait.
- **The rules are moving.** The same update says the policy pages are being refreshed, the endpoints open to development and personal keys are changing, and League's API changes will be explained after a reveal in January 2027. Read the policies again on the day you submit.
- **A personal key for your own PC.** A personal key needs no verification and does not expire each day, but may not serve the public, open betas included. Registering one now would spare you pasting a new development key every 24 hours.

## 1. Blockers: fix before you apply

| # | What | Why Riot cares | State |
|---|---|---|---|
| 1 | **A website.** | The portal docs say an incomplete website makes approval unlikely. | Done. Live at https://aledecicco.github.io/crit/ with the pictures the README uses. |
| 2 | **A privacy policy.** | The server keeps PUUIDs, Riot IDs of signed-in players, and crawled matches. | Done. Live at `/privacy.html`, approved on 2027-01-01, with the contact address and the server named as hosted in the United States once it runs. Private vulnerability reporting, which `SECURITY.md` points to, is still off on GitHub. |
| 3 | **Pictures and a short video.** | Riot must see the user flow: opening Crit, champion select, loading, in game with the overlay, after the game. | The application links a picture for every step but the loading screen, all from made-up data. A two-minute video of one game, with other players' names cut or blurred, would add to it and can follow on the product page. |
| 4 | **A release that matches the application.** | A reviewer who installs Crit should see what the application describes, and nothing half-built. | v0.29.2 matches the application as of this page. Any release after it means reading section 5 of the application again. |
| 5 | **A Windows pass on the release build.** | "A new app that is fully functional and testable by Riot" is the strongest form of evidence. | You have played on the dev build since 2026-12-12. Strike from section 4 what you have seen work, and play one ranked game and one replay on the installed release for the rest. |
| 6 | **The form's blanks.** | An application with brackets in it reads as unfinished. | Done. No bracket is left in [riot-application.md](riot-application.md). |

## 2. Policy risks: decide before you apply

Each of these is something a reviewer could refuse. They are ordered by risk. The application doc discloses every one of them; hiding a feature from the audit is worse than being told no.

| Risk | Feature | The rule it touches | Recommendation |
|---|---|---|---|
| **Medium** | **Duel seasons.** Ranked duels are a monthly tournament per region: join, 20 players to start, late entry, a queue inside it, standings by points that end with the month. The Elo rating and the standing ladder are removed from the code. | "Products cannot create alternatives for official skill ranking systems such as the ranked ladder." Tournaments are allowed with 20 players or more and fair win conditions; Riot has not said whether back-to-back monthly ones count as a tournament or a ladder. Custom-game results also may not be shown publicly without the player's opt-in. | Under construction and out of this application. Question 14 asks Riot. Results still rest on both apps agreeing until tournament codes exist. |
| **High** | **Against their five.** Damage dealt to and taken from the enemy five, worked out from their visible items and levels, with the item that "adds the most for its gold" marked. | "Products may not provide any game-session-specific information that would be previously unknown to the player." Marking one item also leans toward dictating a decision. | Never asked of Riot until now; question 11 in the application asks it. Be ready to move it behind the gate (one line in `construction.ts` plus the panel) if Riot says no. Dropping the "most for its gold" mark would lower the risk today. |
| **Medium** | **Boards.** Global boards of match-v5 challenge values per role, with names of signed-in players. | The approved leaderboard use case is "Official Ladder Leaderboards". A board of one stat is not a skill ranking, but it is a public ranking of named players. | Now under construction. Keep question 9. It needs the production key, RSO and a hosted server anyway. |
| **Medium** | **Skill glow.** A ring on League's own Q, W, E or R button for the skill to level. | It shows one choice, drawn over the game's HUD. Static pre-game data is approved; "apps that dictate player decisions" are not. | Disclosed as question 12. It has a setting and is on by default; consider off by default until Riot answers. |
| **Medium** | **Lane opponent on the overlay.** Their level while above yours, and a legendary item they finished, for 20 seconds. | Same rule as Against their five, but it repeats the Tab scoreboard without computing anything. | Already question 10. You chose to keep it on (2026-12-10). |
| **Medium** | **CommunityDragon and Riot's CDN.** Ability formulas and lane icons come from CommunityDragon; ability clips play from `lol.dyn.riotcdn.net`. | "Products should use supported services from Riot Games for data ingestion", and the approved asset sources are Data Dragon and the Press Kit. | Disclosed as question 13. Most stats sites do the same, but nobody has told Crit it may. |
| **Medium** | **Auto-accept, auto-ban and auto-pick.** Each is a toggle the player turns on: accept the matches of the running search, until it ends; lock in the champion they named as their ban, or as their pick, once, when that turn comes. Off by default every time, never a setting. | Riot's pages (general policies, League docs, the 2019 League client API post; read 2026-12-22) name none of the three. The nearest rules are "Products should not remove game decisions" and the unapproved "Apps that dictate player decisions"; the 2019 post allows only endpoints on an approved list that is not published. | Disclosed as question 15, with the endpoints in the table. The player makes each decision when arming it. If Riot says no, take the toggles out (`AutoTurn.tsx`, the toggle in `PlayButton.tsx`, `armed.rs`); a click on Accept and the hover stay. |
| **Low** | **Play, Accept and Decline** through the League client; rune, spell and item-set import. | The League client API is unsupported; Riot asks products to say which endpoints they use and how. Nothing forbids these on a click. | The application now lists every endpoint with its method and what triggers it. Each of these runs on its own click. |
| **Low** | **Jungle camp countdown** on the overlay, for the camps of the player's own first clear. | Information must be available in regular play. The game shows these timers itself once a camp is seen cleared. | Disclosed in the feature list. |
| **Low** | **The clock, Level 6 and Your lane** in champion select. | They state aggregate win rates by game length and damage from static data. The clock could be read as a prediction. | The copy says what past games showed and never a chance of winning. Disclosed. |
| **Low** | **The name.** The app was called Rift: half of Summoner's Rift and of Wild Rift, a registered trademark of an unrelated online game, and a name other League tools already use (Rift Companion, Riftly, RiftStats). | Riot: products "cannot closely resemble Riot's games or products in style or function". Trademark law is its own question. | Renamed to Crit on 2026-12-11. No League tool was found using it. Claude cannot clear a trademark: check the USPTO and EUIPO registers before buying a domain. |

## 3. Done

- **Under construction gate.** Duels, Boards, Sign in with Riot and highlight clips are shut behind one list, `apps/desktop/src/construction.ts`.
- **Application doc** written around Riot's two questions, with the user flow, every Riot API, every League client endpoint, data handling, and the features left out of this audit: [riot-application.md](riot-application.md). On 2026-12-31 it gained the pictures, five picks and bans in the policy table, and the champion page's win rate over time.
- **README and site** rebuilt around pictures a suite retakes (`pnpm shots`).
- **Name, logo and bundle identifier.** Crit, `io.github.aledecicco.crit`.

## 4. Never confirmed on a Windows client

From PRODUCT.md's open list. Each is a thing a reviewer could hit in the first ten minutes.

- The overlay: live updates, holding Tab, dragging a widget without focus, and the WebView2 transparency switches.
- Where the skill glow lands at each resolution, window mode and HUD scale.
- Replays: the client's download states, the jump to a moment, the camera following the player. "Watch from" is still open in the app; highlight clips are gated because a run on your PC failed and the log from the retry never came back.
- That closing the main window quits Crit and closes the overlay.
- The client's end-of-game stats and match history, read in the shape of the 16.21 schema and never checked against a recording.
- A reconnect, read from the gameflow phases as Riot names them.
- The live screen's rarer kill-feed lines: quadra and penta kills, and the Elder, Infernal, Mountain and Chemtech dragons.

If any of these fails in your pass, the fix is either a repair or one more line in `construction.ts`.

## 5. Smaller things

- **Code signing.** The installer is unsigned, so Windows SmartScreen warns a reviewer before they see Crit. The plan is SignPath Foundation, which needs its own application and a privacy policy. Say so in the application until it is signed.
- **Made-up stats.** Without the server every number is made up, and the app does not say so. The application tells the reviewer in section 9; keep that line until a test server is hosted.
- **Repo page.** The website is set. The GitHub description and topics are still empty.
- **PLAN.md is out of date.** It still describes 95% intervals, a removed feature, and a feature table that predates half the app. It now opens with a note that says so and points to PRODUCT.md and the application doc. Delete it once nothing in it is still needed.
- **Two lines of copy lean past the voice.** Champion select's team tips are imperative ("Ward deeper and move together"), which reads closer to dictating than the rest of Crit, and the one thing shows a range ("usually have 62–78"), which the voice bans. Both are wording decisions with a behaviour change behind them, so they were left for you.
- **Bundle identifier.** Now `io.github.aledecicco.crit`, which claims no domain that is not yours. A player who had Rift keeps their data: Crit takes over Rift's folders the first time it starts, and its installer removes Rift. Neither has run on Windows yet. Change the identifier before the first Crit release or not at all.
- **Sign in with Riot** has never run against Riot. It cannot until Riot grants the RSO client, which comes after the production key.

## 6. What is yours

1. Turn on private vulnerability reporting on GitHub.
2. Nothing: the region is LA2, the one you play on, so you can check the stats against your own games. The server goes in the United States, where Riot serves LA2 matches from its Americas route.
3. The video, if you want one.
4. One ranked game and one replay on the installed v0.29.2, with `crit.log`.
5. Decisions on the high and medium risks in section 2, if you disagree with a recommendation.
6. Submit the form on the Developer Portal. Only you can sign in there.
