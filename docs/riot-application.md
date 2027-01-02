# Riot production key application

A draft for the Developer Portal's product registration ("Register Product", large-scale product, League of Legends). Copy each section into the form's matching field, or attach this page. Anything in [brackets] is yours to fill in before you submit. [riot-readiness.md](riot-readiness.md) lists what to finish first.

Riot asks two things of an application: is the use case approved, and does the developer show they will deliver it. Sections 1 to 4 answer the first, sections 5 to 9 the second.

## 1. At a glance

| | |
|---|---|
| Product name | Crit |
| What it is | A free, open-source League of Legends companion app for Windows |
| Key requested | Production, Standard APIs. No Tournaments API. Riot Sign On later (section 4) |
| Price | Free. No ads, no paid tier, no in-app purchases |
| Website | https://aledecicco.github.io/crit/ |
| Source | [github.com/aledecicco/crit](https://github.com/aledecicco/crit), AGPL-3.0 |
| Download | [github.com/aledecicco/crit/releases](https://github.com/aledecicco/crit/releases) |
| Region at launch | LA2 (Latin America South) |
| Contact | alejandrodecicco99@gmail.com |

## 2. Product description

Crit helps a player get better from their own games. It shows champion builds and win rates by role and rank, follows the player through champion select and the game, and after each game turns what happened into one thing to work on.

It is a native desktop app of a few megabytes. It never reads game memory and never injects into the game. It reads the League client and the game's Live Client Data API on the player's own computer, and Riot's web APIs only through Crit's server, which holds the API key. The key never ships in the app.

**How it helps players, measurably.** A player picks one focus goal (such as 70 CS by 10 minutes); Crit tracks it in every game and keeps the run of games that met it. After each game it explains each death from what the scoreboard showed, names the largest gap to the player's own usual, and offers it as the next goal. Insights show which early numbers go with the player's wins. All of it comes from the player's own games, recorded on their computer.

## 3. User flow

No account and no setup. The player installs Crit and opens it beside the League client.

1. **Home.** Crit reads who is signed in to the League client and shows their Riot ID and rank, their focus goal, their last game, the patch's changes to the champions they play, and their recent games. A Play button joins the queue through the client, as the client's own button does. While the search runs the player can turn on Auto-accept for that one search. ([picture](screenshots/home.webp))
2. **Champion select.** Crit follows the picks and bans the client shows. It opens the build for the player's champion and lane, with alternatives, and imports runes, summoner spells and an item set when the player clicks. It suggests picks from the player's own champions and bans for their lane, each with the win rate behind it. The player can arm the champion they show as their ban or their pick, and Crit locks it in once when that turn comes. ([picture](screenshots/draft.webp), [the draft panels](screenshots/draft-read.webp))
3. **Loading.** The player's champion and both teams as champion select left them. Once the game names the players, the rank of each visible player.
4. **In game.** Six small overlay windows over the game, each read in a glance: the player's gold and CS against the usual for their champion, their level and CS beside the lane opponent's, a jungler's first clear, an enemy's power spike, the build path with finished items checked off and the next skill, and a recap while dead. The app's own window, on a second monitor, is a live screen of the player's numbers, a timeline of the kill feed's lines that involve them, and their build. ([overlay](screenshots/overlay.webp), [up close](screenshots/overlay-close.webp), [while dead](screenshots/overlay-death.webp), [live screen](screenshots/live.webp))
5. **After the game.** The result, both teams' scoreboard, how the focus goal went, the badges the game earned, and the review: each death explained, the one thing to work on, a note for the next time against that lane opponent. ([review](screenshots/review.webp), [how the game went](screenshots/story.webp))
6. **Between games.** Champions (the tier list by role and rank, and each champion's page), the player's profile (every game with its review), Insights, Groups (the people the player keeps queueing with), patch notes, and any player's profile by Riot ID. ([tier list](screenshots/tier-list.webp), [champion](screenshots/champion.webp), [Insights](screenshots/insights.webp), [Groups](screenshots/groups.webp), [profile](screenshots/profile.webp), [patch notes](screenshots/patch.webp))

The pictures are taken from the app running on made-up data, so no other player's name is in them.

## 4. Not in this application

Four features are built but shut in the app behind an Under construction screen. None of them can be reached in the release this application points to. Each will be submitted for audit on the product's page before it opens.

| Feature | What it would do | What it waits on |
|---|---|---|
| Sign in with Riot | Riot Sign On, `openid` scope, so a player can put their Riot ID beside their places on the boards. The server uses Riot's tokens once to read `accounts/me`, then discards them; it keeps the PUUID, the Riot ID and a hash of its own session token | The production key, then an RSO client |
| Boards | Global boards per role of match-v5 challenge values (such as jungle CS by 10 minutes). A player sends only which ranked game to add; the server reads every number from match-v5. Names show only for signed-in players | RSO, a hosted server, and Riot's answer to question 9 |
| Duels | 1v1 custom games between two Crit players who both signed in, with a record against each opponent. Ranked play is a monthly tournament per region: players join (from three days before the month, or at any time during it), play starts on the first once 20 have joined, the queue pairs only that tournament's players, and its standings by points (3 a win, 1 off a loss) end with the month. Nothing carries over but past placements. No rating, no Elo, and no ladder outside a tournament | RSO, a hosted server, the Tournaments API for tournament codes, and Riot's answer to question 14 |
| Highlight clips | Films the player's kill streaks from a replay through the game's Replay API and saves them to their Videos folder | A check on a Windows client |

## 5. Features in this application

**Champions.** A tier list by role and rank with win, pick and ban rates, from ranked solo games (queue 420) of the current patch. Champion pages: abilities from Data Dragon; the most played build and its alternatives with runes, spells and skill order, each with its own win rate; the champion's win rate by game length; the player's own games on the champion, with their CS a minute beside the usual and their win rate on it by day or week. ARAM games (queue 450) are aggregated the same way into a table of their own, with no roles: a champion's win rate and most played build in ARAM, shown in ARAM's champion select and games only.

**Champion select.** The picks and bans the client already shows. Rune, spell and item-set import, each on a click, never without one, from the main build or an alternative the player picks. Up to five picks, the player's own champions by their own record first and then the lane's strongest, and up to five bans for their lane, each with its win rate. Three panels of aggregate data about the draft: the win rate of each team's champions in games of each length this patch; how each team's damage splits into physical, magic and true; and the player's champion read against the draft, its win rate against each enemy shown and with each teammate shown. They state what past games show, never a chance of winning this game. Beside them, the player's own record against the likely lane opponent. Allies' names, which ranked hides, are never read or looked up.

**Loading screen.** Rank and recent results for players whose names the loading screen shows. Hidden players are never looked up.

**Overlay.** Six separate always-on-top windows, one a widget, and a seventh for the skill glow. They do not inject into the game.

- *Your numbers:* gold earned against the usual for the champion and role at this second; CS per minute; the focus goal; CS against the usual for the champion and role at this second; from 3:00, vision score against the player's own usual.
- *Build:* the pre-game build path with finished items checked off; the next item with its recipe parts, their shop price, and which the player's gold covers; the pre-game skill order with the next skill.
- *Lane:* two things the Tab scoreboard shows of the lane opponent, beside the player's own: their level and their CS.
- *Jungle:* for junglers, the first clear timed camp by camp from the player's own gold against their fastest.
- *Power spikes:* after the Tab scoreboard shows it, for 45 seconds for the lane opponent and 20 for any other enemy: a legendary item they just finished, one of their first three, or their reaching level 6, 11 or 16, with how far ahead of the usual time for their champion it came. No cooldowns and no timers on enemy abilities or summoner spells.
- *While dead:* the respawn countdown, the killer's champion, and the one reason the death is put down to, from the kill feed and the scoreboard: how many enemies took part, how many teammates were dead, the killer's level or score against the player's, the gold the player carried unspent, or the player's armor or magic resist.
- *Skill glow:* while a skill point waits, a faint ring on League's own Q, W, E or R button for the skill the pre-game build levels next. It is a separate window placed from the game's window size and HUD scale. It shows nothing in exclusive fullscreen, and can be turned off.

**Live screen.** The app's own window while a game runs, read from the Live Client Data API once a second: the player's K / D / A, CS, vision score, level and gold earned; CS and gold against the usual; a timeline of the kill feed's lines that involve the player, the objectives either team took, each fight with the kills of each side, and the enemies' power spikes; the items the player finished; their deaths; the badges the game has proven; the build path. One panel, "your lane", states both players' level, CS and K / D / A and the opponent's finished items as the Tab scoreboard shows them, beside the lane's win rate this patch and what each champion usually has at 10:00. The draft's win rates by game length and the enemy team's damage split stand as in champion select. One panel, "against their five", takes the items of the build the player does not hold yet and states for each what it changes against the enemy team as the Tab scoreboard shows it: the player's damage after each enemy's armor and magic resist, the enemy five's damage to the player, and the player's health, from champion base stats, levels and visible items; the item whose armor or magic resist takes the most off the enemy team's damage for its gold is marked. Nothing on the live screen states enemy gold, positions, timers or cooldowns.

**After the game and Games.** The scoreboard as the client's end-of-game screen showed it. The review: each death with what the scoreboard showed of it; the one thing. How the game went: the gold between the teams minute by minute, the fights and the objectives, from the client's match history and the kill feed as Crit kept it; with the server, from the match-v5 timeline of the player's own game. "Watch from" opens the replay at a death or a lost lead through the client's replay endpoints and the game's Replay API.

**Insights.** From the player's own games: which early numbers go with their wins, recurring mistakes, how they play, how their team's fights go with and without them, where leads slipped, and build experiments the player runs on themselves.

**Play button.** Joins and leaves the queue and accepts or declines a ready check through the client's lobby endpoints, each on a click. With the client closed, it opens League through the Riot Client, on a click. In a lobby with friends it shows who they are, the roles they picked and how the games played together went. Beside it, session form: the player's own win rate in their current situation (their first game, after losses, deep in a session, late at night), worded fresh, cold, warmed up, steady, tilted or tired, with both win rates in a sentence under it. It reports the past and never predicts or blocks a game.

**Badges.** Rare things a player did in a game, such as a pentakill, read from match-v5's challenges and participant stats. Seven that the game's own scoreboard and kill feed already show are read from the Live Client Data API, so a game shows them before Riot has it.

**Groups.** The players who were on the player's side in three or more games in the client's match history, with the group's record together. Computed and kept on the player's computer.

**Profiles.** Rank and match history by Riot ID. Custom games are never served.

**Patch notes.** Data Dragon compared between patches, with the player's champions first, and for each changed champion its win rate before and after.

**Replays.** League ships the Replay API off, and Riot's docs turn it on with `EnableReplayApi=1` under `[General]` in `Config/game.cfg` ([Replay API](https://developer.riotgames.com/docs/lol#game-client-api_replay-api)), as League Director does. Crit writes that one line when the player clicks to watch a replay, never while a game runs, and leaves the rest of the file as it was.

## 6. Data sources

### Riot web APIs, called only by Crit's server

| API | Use |
|---|---|
| `account-v1` by Riot ID | Profiles and loading-screen lookups |
| `summoner-v4` by PUUID | Profile icon and level |
| `league-v4` entries by PUUID | Ranks on profiles and the loading screen |
| `league-v4` entries by tier and division, and the apex leagues | Seeding the stats crawler |
| `match-v5` ids, match and timeline | Match history; ranked solo games of the current patch for aggregate stats, builds, pace and matchups |
| `match-v5` match and timeline of the player's own games | "How the game went", Insights and badges. The app sends the PUUID the client gives it |

Responses are cached: matches for good, profiles for 2 minutes. The server counts every rate-limit window itself and backs off on a 429. Background crawling uses at most 70% of each window, so player lookups always fit.

### League client API (LCU), on the player's computer

Crit knows this API is unsupported and may change without notice. A failed call disables the feature that needed it and nothing else. Every write follows a click. Three writes follow it later, each armed by a click and off by default every time: accepting the matches of the search the player is in, until that search ends, and locking in the one champion they named as their ban and as their pick, each once. A fourth is a hover and never a lock: a ban the player clicked in Crit before the ban phase is shown in the client once when their ban comes up, unless they hover or lock one themself. None is a setting, and none outlives its search or its champion select.

| Endpoint | Method | Use |
|---|---|---|
| `/lol-summoner/v1/current-summoner`, `/lol-ranked/v1/current-ranked-stats`, `/lol-chat/v1/me`, `/riotclient/region-locale`, `/lol-platform-config/v1/namespaces/LoginDataPacket/platformId` | GET | Who is signed in, their rank and their region |
| `/lol-gameflow/v1/gameflow-phase`, `/lol-gameflow/v1/session`, `/lol-gameflow/v1/availability` | GET | Which screen the player is on, and whether the client can queue yet |
| `/lol-champ-select/v1/session` | GET, WebSocket | Picks and bans as the client shows them |
| `/lol-champ-select/v1/session/actions/{id}` | PATCH | Show a suggested champion as the player's ban or pick, on a click (hovered, not locked). A ban clicked while players still plan, when the client keeps none, is shown once when the player's ban comes up and they show no other. Lock in the champion the player armed as their ban or pick, once, when that turn comes |
| `/lol-champ-select/v1/session/my-selection` | PATCH | Summoner spell import, on a click |
| `/lol-perks/v1/pages`, `/lol-perks/v1/pages/{id}`, `/lol-perks/v1/inventory`, `/lol-perks/v1/currentpage` | GET, POST, PUT, DELETE | Rune page import, on a click. When every slot is taken it overwrites the selected page |
| `/lol-item-sets/v1/item-sets/{summonerId}/sets` | GET, PUT | Item set import, on a click |
| `/lol-lobby/v2/lobby`, `/lol-lobby/v2/lobby/members/localMember/position-preferences`, `/lol-lobby/v2/lobby/matchmaking/search` | GET, POST, PUT, DELETE | The Play button: make a ranked lobby with the player's two roles, start and stop the search, each on a click |
| `/lol-lobby/v2/lobby`, `/lol-summoner/v2/summoners/puuid/{puuid}` | GET | Who is in the player's own lobby with them, beside the Play button: their names, icons and picked roles, and the record of the games they played together |
| `/lol-matchmaking/v1/ready-check`, `.../accept`, `.../decline` | GET, POST | Accept and Decline, each on a click. With Auto-accept turned on for the running search, Crit accepts each match that search finds, until the search ends; it is off at the start of every search |
| `/lol-end-of-game/v1/eog-stats-block` | GET | The scoreboard after a game |
| `/lol-match-history/v1/products/lol/current-summoner/matches`, `/lol-match-history/v1/games/{id}`, `/lol-match-history/v1/game-timelines/{id}` | GET | The player's own match history, the gold and events of their own games, and Groups |
| `/lol-champion-mastery/v1/local-player/champion-mastery` | GET | The player's champions |
| `/lol-replays/v1/metadata/{id}`, `.../create`, `/lol-replays/v1/rofls/{id}/download`, `.../watch` | GET, POST | Download and open a replay, on a click |
| `/lol-game-settings/v1/game-settings` | PATCH | Turn on the Replay API, on the same click |

Duels, which are not in this application, would add `/lol-lobby/v2/lobby/invitations`, `/lol-lobby/v2/received-invitations` and `/lol-lobby/v1/lobby/custom/start-champ-select`. The code is in the repo and cannot run while the feature is shut.

### Game client APIs, on the player's computer

- **Live Client Data API** (port 2999): read once a second while a game runs, and four times a second only while the player jungles before 6:00, for the clear timer.
- **Replay API** (same port, while a replay runs): `/replay/playback`, `/replay/render`, `/replay/recording`.

### Static data

- **Data Dragon**: champions, items, runes, summoner spells, images.
- **CommunityDragon**: each champion's ability formulas from the game's files, for damage numbers Data Dragon gives only as text, and the lane position icons. See question 13.
- **Riot's CDN** (`lol.dyn.riotcdn.net`): ability preview clips, played from Riot's own address and never rehosted.

## 7. Data handling

- **On the player's computer:** their recorded games (their own numbers each minute, each death, the end-of-game scoreboard as the game showed it), goals, groups, bans, settings, and a diagnostic log that holds no player names and no game snapshots. Kept per League account. None of it is sent anywhere.
- **On Crit's server:** Riot's responses for matches and profiles, and aggregates built from ranked matches. No account is needed and nothing is stored about a player beyond what Riot's API returns for a lookup.
- **Never:** MMR or Elo estimates, lookups of players the game hides, custom-game data, or data sold or passed to a third party.
- The Riot API key stays on the server. `scripts/check-policy.sh` runs in CI and fails any desktop build that contains a Riot API host or key.
- Until a production key is granted, the server runs only on the developer's own PC, on a development key that is typed in at each start and never saved. Public releases do not include the server, and show made-up stats in its place.
- Privacy policy: https://aledecicco.github.io/crit/privacy.html.

## 8. Policy points

| Rule | How Crit meets it |
|---|---|
| No unfair advantage; nothing a player could not learn in regular play | The overlay and live screen show the player's own numbers, pre-game static data, and what the Tab scoreboard and kill feed show. No enemy gold, positions, cooldowns or ultimate timers. Questions 10 to 12 ask about the three places Crit repeats or combines visible data |
| Do not dictate decisions | Builds show alternatives; picks and bans come as up to five, each with its numbers; nothing is imported, queued, accepted or locked in without a click. Auto-accept, auto-ban and auto-pick are each turned on by the player, the accept for one search and the ban and the pick for one use on a champion the player chose, and each is off again when a new search or champion select starts (question 15) |
| No alternative to the ranked ladder; no MMR or Elo | Only league-v4's official ranks. The duel ladder Crit was first built with is gone; duels are ranked only inside a monthly tournament (question 14) |
| Do not de-anonymize or analyze hidden players | Ranked allies in champion select are never read. Loading-screen lookups use only names the game shows |
| No Arena or Augment win rates | None |
| Custom games | Never served or shown |
| Riot IDs, not summoner names | Riot IDs everywhere |
| No ads in Riot properties; a free tier | No ads anywhere; free |
| Legal notice | In the app's footer on every screen, in the README and on the site |
| API key not in a distributed binary | Server only, checked in CI |
| One product per key | Crit only |

## 9. Working prototype

- **Install:** the latest installer from [Releases](https://github.com/aledecicco/crit/releases). It is not code-signed yet, so Windows SmartScreen asks before it runs.
- **What a reviewer sees:** every feature of section 5 that reads the League client or the game works as described. Stats, builds and profiles show made-up numbers, because the server is not hosted until there is a key to host it with.
- **With real numbers:** "Run Crit with your development key" in CONTRIBUTING.md, which runs the server on the reviewer's own PC.
- **Tests:** unit and component tests at 90% line coverage in Rust and 95% in the interface, and end-to-end tests against a Windows build run on every pull request.

## 10. Questions for Riot

1. Is an estimated enemy gold difference, computed from items visible on the scoreboard, allowed? Crit does not show one.
2. Is a build overlay with checked-off progress and the next item's recipe acceptable, given that the build and its alternatives are chosen before the game?
3. Do loading-screen ranks for visible players meet the hidden-player rule?
4. Is import of runes, spells and item sets through the League client, on a click, acceptable for this product?
5. Is session form acceptable? It is the player's own win rate in the same situation, worded fresh, cold, warmed up, steady, tilted or tired, and never a prediction.
6. May Crit's server fetch match-v5 timelines of a player's own games when their app asks, with the PUUID the client gives the app?
7. May Crit set `EnableReplayApi=1` in `game.cfg` when the player clicks to watch a replay, as Riot's docs describe? And later, may clips be recorded through the Replay API to the player's disk?
8. What does a Riot Sign On client need, for the `openid` scope and a redirect to Crit's server?
9. Are global boards per role of match-v5 challenge values acceptable, showing names only for players who signed in and added their own games?
10. May the overlay repeat what the Tab scoreboard shows of the enemies: the lane opponent's level and CS, and a legendary item an enemy just finished or their reaching level 6, 11 or 16, for 45 seconds for the lane opponent and 20 for the others, with no advice attached?
11. May the live screen state damage dealt to and taken from the enemy team, worked out from champion base stats, levels and the items the Tab scoreboard shows, beside each item of the player's pre-game build?
12. May a separate window draw a ring over the game's own skill button for the skill the pre-game build levels next?
13. May Crit read ability formulas and position icons from CommunityDragon, and play ability clips from Riot's CDN?
14. Later, and not in this application: may Crit run monthly 1v1 tournaments under the tournament policy? Each month is one tournament per region with sign-up through Riot Sign On, a fixed start and end, 20 players or more with no upper limit, late entry allowed, free entry and no prizes or wagers. During it, a player who joined queues and is paired with another player of the same tournament on similar points; every game would be made from a tournament code, so Riot's servers report the result. The only ranking is that tournament's standings table (3 points a win, 1 off a loss), shown to its players and ended with the month. Nothing carries over but a player's past placements. It holds no rating, no Elo and no ladder outside a tournament. Is that a tournament in Riot's eyes, or an alternative to the ranked ladder? If the second, what would have to change?
15. May the player arm, by a click, Crit accepting the matches of their running search until it ends, and Crit locking in, once, the one champion they chose as their ban or their pick when that turn comes? Each is off by default every time, and none is a standing setting.

## 11. Rate limits

The standard production limits are enough. Covering a patch on one region at around 100,000 ranked games over two weeks takes about 2 calls a game (match and timeline) plus the id lists, about 0.2 requests a second on average. A cold profile lookup takes about 25 calls and is cached after that.

## 12. Before you submit

- [x] The website is live and section 1 links to it
- [x] The privacy policy is live and section 7 links to it
- [x] Pictures are in section 3
- [ ] The release on GitHub is the one this page describes
- [x] Region and contact are filled in
- [x] Every bracket on this page is gone
