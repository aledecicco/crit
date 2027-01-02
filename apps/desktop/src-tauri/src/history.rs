//! The player's own games, recorded on this computer from the Live Client Data API as they are
//! played: CS and vision score at each minute, each death and what surrounded it, the result, and
//! both teams' scoreboard at the end. Nothing here leaves the computer. The overlay races the
//! jungle clear against the fastest one kept here, and puts the vision score against the usual here.

use std::path::{Path, PathBuf};

use crit_types::badges::{self, Feats};
use crit_types::{Badge, GameMode, Role, Spread, TeamKill};
use lcu::identity::Identity;
use lcu::live::{Ace, DeathEvent, Kills, LiveGame, Moment};
use lcu::scoreboard::Teams;
use serde::{Deserialize, Serialize};

use crate::clear::{ClearTimer, Split, full_clear};
use crate::goals::GoalResult;

/// Shorter games are remakes and are not kept.
const SHORTEST_GAME: f64 = 5.0 * 60.0;
/// Minutes of CS kept for a game. Later minutes are rarely compared.
const MINUTES: usize = 60;
/// Games kept on disk, newest last.
const KEPT: usize = 500;
/// A game recorded without the client's id is the one the match history files, on the same
/// champion, when the two ended within this long of each other: the history counts from the
/// game's creation, before its loading screen.
const SAME_GAME_MS: i64 = 10 * 60_000;
/// The player's usual vision score comes from their latest games in the role.
const USUAL_GAMES: usize = 10;
/// Games in the role that must reach a moment before their vision score there is the player's usual.
const USUAL_FROM: usize = 5;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct GameRecord {
    /// Unix time in milliseconds.
    pub ended_at: i64,
    /// The client's game id, for its replay. `None` when the client was not reachable.
    #[serde(default)]
    pub game_id: Option<u64>,
    /// Data Dragon's champion id.
    pub champion: String,
    /// The skin the player wore, by Data Dragon skin number, a chroma as the skin it colours.
    /// `None` for games recorded before Crit kept it, or when the game did not say.
    #[serde(default)]
    pub skin: Option<u16>,
    pub role: Option<Role>,
    /// The kind of game it was. Games recorded before Crit kept it read as Summoner's Rift's.
    #[serde(default)]
    pub mode: GameMode,
    /// The enemy champion in the same role.
    pub opponent: Option<String>,
    /// `None` when the game's end was not seen, as when the client closed first, and no scoreboard
    /// kept since tells it.
    pub won: Option<bool>,
    pub seconds: u32,
    /// CS by the end of each minute, from minute 1.
    pub cs: Vec<u32>,
    /// Vision score by the end of each minute, from minute 1. Empty for games recorded before Crit
    /// kept it.
    #[serde(default)]
    pub vision: Vec<u32>,
    pub deaths: Vec<Death>,
    /// A line the player wrote about the game, from when Crit kept one: no longer written or shown.
    #[serde(default)]
    pub note: Option<String>,
    /// The patch the game was played on, e.g. `16.23`. `None` for games recorded before Crit kept it.
    #[serde(default)]
    pub patch: Option<String>,
    /// When each camp of a jungler's first clear was done, in seconds: six for a full clear, fewer
    /// when it ended early. Empty off the jungle. Games recorded before Crit timed only the first
    /// clear kept every gold jump until 6:00 as `clear`, which is no longer read.
    #[serde(default)]
    pub first_clear: Vec<f64>,
    /// Who played it, to ask Riot for the game. `None` when the client could not say.
    #[serde(default)]
    pub player: Option<Identity>,
    /// Both teams as the game showed them at its end, blue side first: the client's end-of-game
    /// stats once they come, the live game's last scoreboard until then. `None` for games recorded
    /// before Crit kept them.
    #[serde(default)]
    pub teams: Option<Teams>,
    /// The player's own kills as the game announced them, for highlight clips without Riot's
    /// record of the game. `None` for games recorded before Crit kept them.
    #[serde(default)]
    pub kills: Option<Kills>,
    /// The kill feed from the player's side as the game left it: their takedowns and every
    /// objective with the team that took it and whether it was stolen, which Riot's record of a
    /// game does not place. `None` for games recorded before Crit kept it.
    #[serde(default)]
    pub feed: Option<Vec<Moment>>,
    /// Every champion killed in the game with who was in each kill, for its fights without Riot's
    /// record of the game. `None` for games recorded before Crit kept them.
    #[serde(default)]
    pub team_kills: Option<Vec<TeamKill>>,
    /// Every ace the game announced, either team's, which Riot's record of a game does not tell.
    /// `None` for games recorded before Crit kept them.
    #[serde(default)]
    pub aces: Option<Vec<Ace>>,
    /// The player's team's gold minus the enemy's at each minute and then at the end, from the
    /// client's match history once it files the game. `None` until then, and for a game it no
    /// longer keeps.
    #[serde(default)]
    pub gold_lead: Option<Vec<i32>>,
    /// The game's players by the numbers `team_kills` names them with, from the client's match
    /// history: with it, a kill says who was in it. `None` until the history has filed the game.
    #[serde(default)]
    pub cast: Option<Vec<lcu::match_history::Cast>>,
    /// Every objective with who took it; `None` until the client's match history has told it.
    #[serde(default)]
    pub taken: Option<Vec<lcu::match_history::Taken>>,
    /// The badges the game itself proved as it was played (`crit_types::badges::PROVABLE`), in the
    /// order badges show. `None` for games recorded before Crit read them.
    #[serde(default)]
    pub badges: Option<Vec<Badge>>,
    /// How the focus goal went in the game. `None` without a goal, in a game too short to count,
    /// or in games recorded before Crit kept it.
    #[serde(default)]
    pub goal: Option<GoalResult>,
}

impl GameRecord {
    /// Whether the client's match history could give the game a fuller scoreboard: it has none, or
    /// only the live game's, which shows no one's gold.
    #[must_use]
    pub fn wants_scoreboard(&self) -> bool {
        self.game_id.is_some()
            && self.teams.as_ref().is_none_or(|teams| teams.iter().flat_map(|t| &t.players).all(|p| p.gold.is_none()))
    }

    /// The game as it counts: a loss on Summoner's Rift given up before a team can give up with
    /// all its players is forgiven, since one of them left, so it has no result, like a game
    /// whose end was not seen.
    #[must_use]
    pub fn counted(mut self) -> Self {
        if self.mode.has_lanes() && self.won == Some(false) && self.seconds < lcu::match_history::EARLIEST_SURRENDER {
            self.won = None;
        }
        self
    }

    /// Whether the client's match history could still give the game its gold, its kills or its
    /// kill feed, minute by minute.
    #[must_use]
    pub fn wants_gold(&self) -> bool {
        self.game_id.is_some()
            && (self.gold_lead.is_none()
                || self.team_kills.is_none()
                || self.feed.is_none()
                || self.cast.is_none()
                || self.taken.is_none())
    }

    /// Whether a scoreboard's line read from elsewhere is the player's own: by PUUID, or by
    /// champion where the record or the line has none.
    #[must_use]
    pub fn is_mine(&self, puuid: &str, champion: &str) -> bool {
        match &self.player {
            Some(player) if !puuid.is_empty() => player.puuid == puuid,
            _ => champion == self.champion,
        }
    }

    /// A game Crit did not see played, as the client's match history tells it: the player's
    /// champion, result, CS by the minute and deaths. Its scoreboard, gold and kills are filled in
    /// from the same history like any recorded game's; what only the running game shows, as the
    /// vision score by the minute and the first clear, it never has. `None` when `slug` does not
    /// know the player's champion.
    #[must_use]
    pub fn unseen(
        game: lcu::match_history::Unseen,
        player: Option<Identity>,
        slug: impl Fn(crit_types::ChampionId) -> Option<String>,
    ) -> Option<Self> {
        let deaths = game
            .deaths
            .into_iter()
            .map(|death| Death {
                at: death.at,
                killer: death.killer.and_then(&slug),
                killer_level: death.killer_level,
                level: death.level,
                enemies: u8::try_from(death.by.len()).unwrap_or(u8::MAX),
                unspent_gold: death.unspent_gold,
                by: death.by.into_iter().filter_map(&slug).collect(),
                killer_score: death.killer_score,
                allies_dead: 0,
                armor: None,
                magic_resist: None,
            })
            .collect();
        Some(Self {
            ended_at: game.ended_at,
            game_id: Some(game.game_id),
            champion: slug(game.champion)?,
            skin: None,
            role: game.role,
            mode: game.mode,
            opponent: game.opponent.and_then(&slug),
            won: Some(game.won),
            seconds: game.seconds,
            cs: game.cs.into_iter().take(MINUTES).collect(),
            vision: Vec::new(),
            deaths,
            note: None,
            patch: game.patch,
            first_clear: Vec::new(),
            player,
            teams: None,
            kills: None,
            feed: None,
            team_kills: None,
            aces: None,
            gold_lead: None,
            cast: None,
            taken: None,
            badges: None,
            goal: None,
        })
    }

    /// Takes the result from the kept scoreboard, when the game's end was not seen and the
    /// scoreboard tells how the player's team did.
    fn settle(&mut self) {
        let told = || self.teams.as_ref()?.iter().find(|t| t.players.iter().any(|p| p.me))?.won;
        self.won = self.won.or_else(told);
    }
}

/// What is known about a game only once it has ended.
#[derive(Debug, Clone, Default)]
pub struct Ended {
    /// Unix time in milliseconds.
    pub at: i64,
    pub game_id: Option<u64>,
    pub patch: Option<String>,
    pub player: Option<Identity>,
    /// The focus goal's result, when the game counted for it.
    pub goal: Option<GoalResult>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Death {
    /// Seconds since the game started.
    pub at: u32,
    /// The killer's champion, `None` for a turret, minion or monster.
    pub killer: Option<String>,
    pub killer_level: Option<u8>,
    /// The player's level.
    pub level: u8,
    /// Enemy champions credited with the kill or an assist.
    pub enemies: u8,
    /// Gold the player was carrying, unspent.
    pub unspent_gold: u32,
    /// The enemy champions credited, the killer first. Empty in deaths kept before Crit recorded them.
    #[serde(default)]
    pub by: Vec<String>,
    /// The killer's kills and deaths at the time.
    #[serde(default)]
    pub killer_score: Option<(u16, u32)>,
    /// The player's teammates dead at the time.
    #[serde(default)]
    pub allies_dead: u8,
    /// The player's armor and magic resist at the time; `None` in deaths kept before Crit recorded them.
    #[serde(default)]
    pub armor: Option<u32>,
    #[serde(default)]
    pub magic_resist: Option<u32>,
}

impl Death {
    /// A death the kill feed announced, with the player's level and gold in the first snapshot of
    /// `game` that shows it.
    #[must_use]
    pub fn seen(death: &DeathEvent, game: &LiveGame) -> Self {
        Self {
            at: death.at,
            killer: death.killer.clone(),
            killer_level: death.killer_level,
            level: game.level,
            enemies: death.enemies,
            unspent_gold: game.current_gold,
            by: death.by.clone(),
            killer_score: death.killer_score,
            allies_dead: death.allies_dead,
            armor: Some(game.armor),
            magic_resist: Some(game.magic_resist),
        }
    }
}

/// One game as it is being played.
#[derive(Debug, Clone, Default)]
pub struct Tape {
    mode: GameMode,
    champion: String,
    skin: Option<u16>,
    role: Option<Role>,
    opponent: Option<String>,
    seconds: f64,
    cs: Vec<u32>,
    vision: Vec<u32>,
    deaths: Vec<Death>,
    /// What each enemy got while the tape ran.
    watch: crate::spikes::Watch,
    won: Option<bool>,
    clear: ClearTimer,
    teams: Option<Teams>,
    kills: Option<Kills>,
    feed: Vec<Moment>,
    team_kills: Vec<TeamKill>,
    aces: Vec<Ace>,
    feats: Feats,
}

impl Tape {
    /// The camps the overlay races at the latest snapshot, as `ClearTimer::on_overlay` says.
    #[must_use]
    pub fn clear_on_overlay(&self) -> Option<(Vec<f64>, bool)> {
        self.clear.on_overlay(self.seconds).then(|| (self.clear.camps(), self.clear.over()))
    }

    /// Each item an enemy got and each level their ultimate came or grew at, oldest first.
    #[must_use]
    pub fn spiked(&self) -> &[crate::spikes::Spiked] {
        self.watch.spiked()
    }

    /// Each death so far, oldest first.
    #[must_use]
    pub fn deaths(&self) -> &[Death] {
        &self.deaths
    }

    pub fn update(&mut self, game: &LiveGame) {
        let first = self.champion.is_empty();
        if first {
            self.champion.clone_from(&game.champion);
            self.mode = game.mode;
            self.role = game.position;
            self.opponent = game
                .players
                .iter()
                .find(|p| !p.ally && p.position.is_some() && p.position == game.position)
                .map(|p| p.champion.clone());
        }
        // Read on any snapshot that says, since the loading screen names none.
        self.skin = self.skin.or_else(|| game.players.iter().find(|p| p.is_me)?.skin);
        // A missed second of polling leaves the same CS on each minute it skipped.
        #[expect(clippy::cast_precision_loss, reason = "minute counts are tiny")]
        while self.cs.len() < MINUTES && game.game_time >= (self.cs.len() + 1) as f64 * 60.0 {
            self.cs.push(game.creep_score);
            self.vision.push(game.vision_score);
        }
        self.watch.update(game);
        for death in game.my_deaths.iter().skip(self.deaths.len()) {
            self.deaths.push(Death::seen(death, game));
        }
        self.clear.update(game);
        self.seconds = game.game_time;
        self.won = game.won.or(self.won);
        self.teams = Some(game.teams.clone());
        self.kills = Some(game.my_kills.clone());
        // The kill feed starts over when the game is rejoined: the longer telling is kept.
        if game.feed.len() >= self.feed.len() {
            self.feed.clone_from(&game.feed);
        }
        if game.kills.len() >= self.team_kills.len() {
            self.team_kills.clone_from(&game.kills);
        }
        if game.aces.len() >= self.aces.len() {
            self.aces.clone_from(&game.aces);
        }
        self.feats = fold(self.feats, game.feats);
    }

    /// The game as kept, or `None` for a remake or a tape that saw no game.
    #[must_use]
    pub fn finish(self, ended: Ended) -> Option<GameRecord> {
        if self.champion.is_empty() || self.seconds < SHORTEST_GAME {
            return None;
        }
        #[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "game time is positive and small")]
        let seconds = self.seconds as u32;
        Some(GameRecord {
            ended_at: ended.at,
            game_id: ended.game_id,
            champion: self.champion,
            skin: self.skin,
            role: self.role,
            mode: self.mode,
            opponent: self.opponent,
            won: self.won,
            seconds,
            cs: self.cs,
            vision: self.vision,
            deaths: self.deaths,
            note: None,
            patch: ended.patch,
            first_clear: self.clear.camps(),
            player: ended.player,
            teams: self.teams,
            kills: self.kills,
            feed: Some(self.feed),
            team_kills: Some(self.team_kills),
            aces: Some(self.aces),
            gold_lead: None,
            cast: None,
            taken: None,
            badges: Some(badges::proven(&Feats { won: self.won == Some(true), seconds, ..self.feats })),
            goal: ended.goal,
        })
    }
}

/// The game's feats so far with a later snapshot's. The kill feed starts over when the game is
/// rejoined, so what it proved stays proved; the scoreboard's worst deficit stays the worst.
fn fold(so_far: Feats, now: Feats) -> Feats {
    Feats {
        won: now.won,
        deaths: now.deaths,
        seconds: now.seconds,
        pentas: so_far.pentas.max(now.pentas),
        kill_deficit: so_far.kill_deficit.max(now.kill_deficit),
        lost_inhibitor: so_far.lost_inhibitor || now.lost_inhibitor,
        smiteless_steals: so_far.smiteless_steals.max(now.smiteless_steals),
        solo_barons: so_far.solo_barons.max(now.solo_barons),
        assist_runs: so_far.assist_runs.max(now.assist_runs),
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct History {
    pub games: Vec<GameRecord>,
}

impl History {
    /// A missing or unreadable file starts an empty history. A game kept without its result takes
    /// it from its scoreboard.
    #[must_use]
    pub fn load(path: &Path) -> Self {
        let mut history: Self =
            std::fs::read(path).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default();
        history.games.iter_mut().for_each(GameRecord::settle);
        history
    }

    /// # Errors
    /// When the folder cannot be created or the file written.
    pub fn save(&self, path: &Path) -> std::io::Result<()> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let json = serde_json::to_vec(self).map_err(std::io::Error::other)?;
        // Written whole then renamed, so a crash never leaves half a file.
        let partial = path.with_extension("json.partial");
        std::fs::write(&partial, json)?;
        std::fs::rename(partial, path)
    }

    pub fn record(&mut self, game: GameRecord) {
        self.games.push(game);
        let excess = self.games.len().saturating_sub(KEPT);
        self.games.drain(..excess);
    }

    /// Whether the game with the client's id `game_id` is kept.
    #[must_use]
    pub fn has(&self, game_id: u64) -> bool {
        self.games.iter().any(|g| g.game_id == Some(game_id))
    }

    /// Keeps a game that was not followed as it was played, in its place by when it ended.
    /// `false` when the game is already kept: under its id, or without one, as a game on the same
    /// champion that ended around then, recorded while the client could not name it.
    pub fn record_unseen(&mut self, game: GameRecord) -> bool {
        let same = |g: &GameRecord| match g.game_id {
            Some(id) => Some(id) == game.game_id,
            None => g.champion == game.champion && (g.ended_at - game.ended_at).abs() < SAME_GAME_MS,
        };
        if self.games.iter().any(same) {
            return false;
        }
        let at = self.games.partition_point(|g| g.ended_at <= game.ended_at);
        self.games.insert(at, game);
        let excess = self.games.len().saturating_sub(KEPT);
        self.games.drain(..excess);
        true
    }

    /// Keeps `teams` on the latest game with the client's id `game_id`, in place of any it had,
    /// and the result they tell when the game's end was not seen.
    /// `false` when no such game is kept.
    pub fn keep_teams(&mut self, game_id: u64, teams: Teams) -> bool {
        let Some(game) = self.games.iter_mut().rev().find(|g| g.game_id == Some(game_id)) else { return false };
        if let Some([own, enemy]) = game.teams.as_ref().and_then(|live| cs_behind(live, &teams)) {
            tracing::info!(
                "cs: the live game's last count stood {own} behind the final one at most on the player's team, {enemy} on the enemy's"
            );
        }
        game.teams = Some(teams);
        game.settle();
        true
    }

    /// Keeps `teams` from the client's match history on the latest game with the client's id
    /// `game_id`, when that game wants a scoreboard: never in place of the end-of-game one.
    /// `false` when it is not kept.
    pub fn fill_teams(&mut self, game_id: u64, teams: Teams) -> bool {
        let Some(game) = self.games.iter_mut().rev().find(|g| g.game_id == Some(game_id)) else { return false };
        if !game.wants_scoreboard() {
            return false;
        }
        game.teams = Some(teams);
        game.settle();
        true
    }

    /// Keeps what the client's match history told of the latest game with its id `game_id`: the
    /// gold between the teams, its players with every kill by their numbers (in place of the kills
    /// the game showed, which name players by other numbers and no place), and the kill feed of a
    /// game recorded before Crit kept it, never in place of the one the game showed, which knows
    /// its steals. `false` when nothing was kept.
    pub fn fill_gold(&mut self, game_id: u64, told: lcu::match_history::Told) -> bool {
        let Some(game) = self.games.iter_mut().rev().find(|g| g.game_id == Some(game_id)) else { return false };
        let before = (
            game.gold_lead.is_some(),
            game.team_kills.is_some() && game.feed.is_some() && game.cast.is_some() && game.taken.is_some(),
        );
        if game.gold_lead.is_none() {
            game.gold_lead = told.gold_lead;
        }
        if game.cast.is_none() {
            game.team_kills = Some(told.team_kills);
            game.cast = Some(told.cast);
        }
        game.feed.get_or_insert(told.feed);
        game.taken.get_or_insert(told.taken);
        before != (game.gold_lead.is_some(), true)
    }

    /// The games of the player `owner`, oldest first: the ones recorded on their account, and the
    /// ones recorded without an account while no other account has games here. Every game before
    /// the client has shown a player.
    pub fn of<'a>(&'a self, owner: Option<&'a str>) -> impl DoubleEndedIterator<Item = &'a GameRecord> {
        let account = |g: &'a GameRecord| g.player.as_ref().map(|p| p.puuid.as_str());
        let shared = self.games.iter().any(|g| account(g).is_some() && account(g) != owner);
        self.games.iter().filter(move |g| owner.is_none() || account(g) == owner || (account(g).is_none() && !shared))
    }

    /// `owner`'s usual vision score `at` seconds into a game in `role`, from their latest games
    /// there that lasted that long. `None` until enough of them have.
    #[must_use]
    pub fn usual_vision(&self, owner: Option<&str>, role: Role, at: f64) -> Option<Spread> {
        let minute = at.max(0.0) / 60.0;
        #[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "a game's minute count")]
        let whole = minute.floor() as usize;
        // Minute 0 is no vision at all; between two minute marks the score is taken as climbing evenly.
        let mark =
            |g: &GameRecord, m: usize| if m == 0 { Some(0.0) } else { g.vision.get(m - 1).map(|&v| f64::from(v)) };
        let mut values: Vec<f64> = self
            .of(owner)
            .rev()
            .filter(|g| g.role == Some(role))
            .filter_map(|g| {
                let (before, after) = (mark(g, whole)?, mark(g, whole + 1)?);
                Some(before + (after - before) * minute.fract())
            })
            .take(USUAL_GAMES)
            .collect();
        if values.len() < USUAL_FROM {
            return None;
        }
        Spread::of(&mut values)
    }

    /// `owner`'s fastest full clear on the champion.
    #[must_use]
    pub fn fastest_clear<'a>(&'a self, owner: Option<&'a str>, champion: &str) -> Option<&'a GameRecord> {
        self.of(owner).filter(|g| g.champion == champion && full_clear(&g.first_clear).is_some()).min_by(|a, b| {
            full_clear(&a.first_clear).partial_cmp(&full_clear(&b.first_clear)).unwrap_or(std::cmp::Ordering::Equal)
        })
    }

    /// Where the overlay's `camps` stand against `owner`'s fastest full clear on `champion`.
    #[must_use]
    pub fn split(&self, owner: Option<&str>, champion: &str, camps: &[f64], over: bool) -> Split {
        Split::of(camps, self.fastest_clear(owner, champion).map(|g| g.first_clear.as_slice()), over)
    }
}

#[must_use]
pub fn history_path(data_dir: &Path) -> PathBuf {
    data_dir.join("games.json")
}

/// How far the live game's last CS stood behind the end-of-game count, the most for any champion:
/// on the player's team, then on the enemy's. `None` unless `live` is a live scoreboard, which
/// shows no gold. For the log, where it says how well the live count can be trusted.
fn cs_behind(live: &Teams, ended: &Teams) -> Option<[u32; 2]> {
    let players = || live.iter().flat_map(|t| &t.players);
    if players().any(|p| p.gold.is_some()) || !players().any(|p| p.me) {
        return None;
    }
    let behind = |own: bool| {
        live.iter()
            .filter(|team| team.players.iter().any(|p| p.me) == own)
            .flat_map(|team| &team.players)
            .filter_map(|shown| {
                let last = ended.iter().flat_map(|t| &t.players).find(|p| p.champion == shown.champion)?;
                Some(last.cs.saturating_sub(shown.cs))
            })
            .max()
            .unwrap_or(0)
    };
    Some([behind(true), behind(false)])
}

#[cfg(test)]
pub mod tests {
    use lcu::live::{DeathEvent, LivePlayer};
    use lcu::scoreboard::{Line, Team};

    use super::*;

    pub fn line(champion: &str, kills: u16) -> Line {
        Line {
            riot_id: None,
            champion: champion.into(),
            role: Some(Role::Middle),
            level: 11,
            kills,
            deaths: 2,
            assists: 6,
            cs: 140,
            gold: None,
            damage: None,
            damage_taken: None,
            damage_turrets: None,
            damage_objectives: None,
            vision: None,
            wards_placed: None,
            wards_killed: None,
            items: [3157, 0, 0, 0, 0, 0, 3340],
            spells: None,
            skin: None,
            me: false,
        }
    }

    fn player(champion: &str, position: Role, ally: bool) -> LivePlayer {
        LivePlayer {
            riot_id: None,
            champion: champion.into(),
            position: Some(position),
            ally,
            is_me: false,
            skin: None,
        }
    }

    fn snapshot(seconds: f64, cs: u32, deaths: Vec<DeathEvent>) -> LiveGame {
        let died = u32::try_from(deaths.len()).unwrap();
        LiveGame {
            game_time: seconds,
            champion: "Ahri".into(),
            position: Some(Role::Middle),
            level: 9,
            creep_score: cs,
            deaths: died,
            current_gold: 1450,
            feats: Feats { deaths: died, ..Feats::default() },
            my_deaths: deaths,
            players: vec![
                player("Ahri", Role::Middle, true),
                player("Zed", Role::Top, false),
                player("Syndra", Role::Middle, false),
            ],
            ..LiveGame::default()
        }
    }

    fn death(at: u32) -> DeathEvent {
        DeathEvent {
            at,
            killer: Some("Syndra".into()),
            killer_level: Some(11),
            enemies: 2,
            by: vec!["Syndra".into(), "Zed".into()],
            killer_score: Some((6, 1)),
            allies_dead: 3,
        }
    }

    /// A game polled every 30 seconds with steady farm, a death at 7:00, and the end seen.
    pub fn played(minutes: u32, cs_per_minute: u32) -> GameRecord {
        let mut tape = Tape::default();
        for half in 0..=minutes * 2 {
            let seconds = f64::from(half) * 30.0;
            let deaths = if half >= 14 { vec![death(420)] } else { vec![] };
            // A point of vision a minute.
            tape.update(&LiveGame { vision_score: half / 2, ..snapshot(seconds, half * cs_per_minute / 2, deaths) });
        }
        let mut last = snapshot(f64::from(minutes * 60) + 4.0, minutes * cs_per_minute, vec![death(420)]);
        last.won = Some(true);
        tape.update(&last);
        tape.finish(Ended { at: 1_000, game_id: Some(42), patch: Some("16.23".into()), ..Ended::default() }).unwrap()
    }

    fn unseen_game(game_id: u64, ended_at: i64) -> lcu::match_history::Unseen {
        lcu::match_history::Unseen {
            game_id,
            ended_at,
            seconds: 1_800,
            mode: GameMode::Rift,
            patch: Some("16.24".into()),
            champion: crit_types::ChampionId(234),
            role: Some(Role::Jungle),
            opponent: Some(crit_types::ChampionId(64)),
            won: false,
            cs: (1..=80).collect(),
            deaths: vec![lcu::match_history::UnseenDeath {
                at: 150,
                killer: Some(crit_types::ChampionId(64)),
                killer_level: Some(3),
                level: 2,
                by: vec![crit_types::ChampionId(64), crit_types::ChampionId(103)],
                unspent_gold: 90,
                killer_score: Some((2, 0)),
            }],
        }
    }

    fn slug(id: crit_types::ChampionId) -> Option<String> {
        let name = match id.0 {
            234 => "Viego",
            64 => "LeeSin",
            103 => "Ahri",
            _ => return None,
        };
        Some(name.to_owned())
    }

    #[test]
    fn a_game_that_was_not_followed_is_kept_as_the_match_history_tells_it() {
        let game = GameRecord::unseen(unseen_game(7, 5_000), None, slug).unwrap();
        assert_eq!(
            (game.game_id, game.champion.as_str(), game.opponent.as_deref(), game.won, game.seconds),
            (Some(7), "Viego", Some("LeeSin"), Some(false), 1_800),
        );
        assert_eq!((game.cs.len(), game.cs[0], game.patch.as_deref()), (MINUTES, 1, Some("16.24")));
        assert_eq!(
            game.deaths,
            [Death {
                at: 150,
                killer: Some("LeeSin".into()),
                killer_level: Some(3),
                level: 2,
                enemies: 2,
                unspent_gold: 90,
                by: vec!["LeeSin".into(), "Ahri".into()],
                killer_score: Some((2, 0)),
                allies_dead: 0,
                armor: None,
                magic_resist: None,
            }],
        );
        assert!(game.wants_scoreboard() && game.wants_gold(), "the rest is filled in from the same history");
        let unknown = lcu::match_history::Unseen { champion: crit_types::ChampionId(1), ..unseen_game(7, 5_000) };
        assert!(GameRecord::unseen(unknown, None, slug).is_none());
    }

    #[test]
    fn an_unseen_game_is_kept_once_in_its_place_by_when_it_ended() {
        let at = |ended_at| GameRecord { ended_at, game_id: Some(u64::try_from(ended_at).unwrap()), ..played(20, 7) };
        let mut history = History { games: vec![at(1_000), at(9_000)] };
        let missed = || GameRecord::unseen(unseen_game(7, 5_000), None, slug).unwrap();
        assert!(history.record_unseen(missed()));
        assert_eq!(history.games.iter().map(|g| g.ended_at).collect::<Vec<_>>(), [1_000, 5_000, 9_000]);
        assert!(history.has(7));
        assert!(!history.record_unseen(missed()), "already kept under its id");

        // The same game, recorded while the client could not name it.
        let unnamed =
            GameRecord { champion: "Viego".into(), game_id: None, ended_at: 5_000 + 120_000, ..played(20, 7) };
        let mut history = History { games: vec![unnamed] };
        assert!(!history.record_unseen(missed()));
        let other = GameRecord { champion: "Ahri".into(), game_id: None, ended_at: 5_000 + 120_000, ..played(20, 7) };
        let mut history = History { games: vec![other] };
        assert!(history.record_unseen(missed()), "another champion is another game");
    }

    #[test]
    fn a_tape_keeps_cs_by_minute_each_death_once_and_the_result() {
        let game = played(20, 7);
        assert_eq!(game.cs.len(), 20);
        assert_eq!((game.cs[0], game.cs[9], game.cs[19]), (7, 70, 140));
        assert_eq!((game.vision.len(), game.vision[0], game.vision[19]), (20, 1, 20), "vision by minute too");
        assert_eq!(
            game.deaths,
            [Death {
                at: 420,
                killer: Some("Syndra".into()),
                killer_level: Some(11),
                level: 9,
                enemies: 2,
                unspent_gold: 1450,
                by: vec!["Syndra".into(), "Zed".into()],
                killer_score: Some((6, 1)),
                allies_dead: 3,
                armor: Some(0),
                magic_resist: Some(0),
            }]
        );
        assert_eq!(
            (game.champion.as_str(), game.role, game.opponent.as_deref()),
            ("Ahri", Some(Role::Middle), Some("Syndra"))
        );
        assert_eq!((game.won, game.seconds), (Some(true), 1204));
    }

    #[test]
    fn the_usual_vision_score_comes_from_enough_of_the_latest_games_in_the_role() {
        let game = |role, per_minute: u32| GameRecord {
            role: Some(role),
            vision: (1..=20).map(|minute| minute * per_minute).collect(),
            ..played(20, 7)
        };
        let mut history = History::default();
        for per_minute in [1, 2, 3, 4] {
            history.record(game(Role::Middle, per_minute));
        }
        history.record(game(Role::Utility, 9));
        history.record(GameRecord { vision: vec![], ..game(Role::Middle, 9) });
        assert_eq!(history.usual_vision(None, Role::Middle, 600.0), None, "four games that say are not enough");

        history.record(game(Role::Middle, 5));
        assert_eq!(history.usual_vision(None, Role::Middle, 600.0), Some(Spread { low: 20.0, mid: 30.0, high: 40.0 }));
        let between = history.usual_vision(None, Role::Middle, 570.0).unwrap();
        assert!((between.mid - 28.5).abs() < 1e-9, "half way to minute 10: {}", between.mid);
        assert_eq!(history.usual_vision(None, Role::Middle, 1200.0), None, "no game reached 21:00");

        for _ in 0..10 {
            history.record(game(Role::Middle, 6));
        }
        assert_eq!(history.usual_vision(None, Role::Middle, 600.0).map(|s| s.mid), Some(60.0), "the latest ten");

        let mut older = serde_json::to_value(game(Role::Middle, 1)).unwrap();
        older.as_object_mut().unwrap().remove("vision");
        assert_eq!(
            serde_json::from_value::<GameRecord>(older).unwrap().vision,
            [] as [u32; 0],
            "kept before vision was"
        );
    }

    #[test]
    fn a_tape_keeps_the_skin_from_the_first_snapshot_that_says() {
        let mut tape = Tape::default();
        let mut game = snapshot(400.0, 40, vec![]);
        tape.update(&game);
        game.players[0] = LivePlayer { is_me: true, skin: Some(14), ..game.players[0].clone() };
        tape.update(&game);
        game.players[0].skin = None;
        game.game_time = 600.0;
        tape.update(&game);

        assert_eq!(tape.finish(Ended { at: 1, ..Ended::default() }).unwrap().skin, Some(14));
    }

    #[test]
    fn a_tape_keeps_the_badges_the_game_proved_even_after_a_rejoin() {
        assert_eq!(played(20, 7).badges, Some(vec![]), "a game that proved none");

        let mut tape = Tape::default();
        let mut game = snapshot(600.0, 60, vec![]);
        game.feats = Feats { pentas: 1, kill_deficit: 16, ..Feats::default() };
        tape.update(&game);
        // Rejoined: the kill feed starts over, and the team has caught up.
        game.game_time = 1_500.0;
        game.feats = Feats { kill_deficit: 2, ..Feats::default() };
        game.won = Some(true);
        tape.update(&game);

        let badges = tape.finish(Ended { at: 1, ..Ended::default() }).unwrap().badges.unwrap();
        let ids: Vec<_> = badges.iter().map(|b| b.id.as_str()).collect();
        assert_eq!(ids, ["penta", "immortal", "kill-deficit"]);
        assert_eq!(badges[0].title, "Penta");
    }

    #[test]
    fn a_tape_keeps_the_last_scoreboard_the_game_showed() {
        let mut tape = Tape::default();
        let mut game = snapshot(400.0, 40, vec![]);
        game.teams[0].players.push(line("Ahri", 3));
        tape.update(&game);
        game.game_time = 900.0;
        game.teams[0].players[0].kills = 5;
        game.teams[0].won = Some(true);
        tape.update(&game);

        let teams = tape.finish(Ended { at: 1, ..Ended::default() }).unwrap().teams.unwrap();
        assert_eq!((teams[0].won, teams[0].players[0].kills), (Some(true), 5));
    }

    #[test]
    fn says_how_far_the_live_cs_stood_behind_the_final_count() {
        let team = |lines: &[(&str, u32, bool)]| Team {
            won: None,
            players: lines.iter().map(|&(champion, cs, me)| Line { cs, me, ..line(champion, 0) }).collect(),
        };
        let live = [team(&[("Viego", 150, true), ("Ahri", 180, false)]), team(&[("Kindred", 50, false)])];
        let ended = [team(&[("Viego", 156, false), ("Ahri", 181, false)]), team(&[("Kindred", 90, false)])];
        assert_eq!(cs_behind(&live, &ended), Some([6, 40]));
        assert_eq!(cs_behind(&ended, &ended), None, "no player marked: not a live scoreboard");
    }

    #[test]
    fn the_end_of_game_scoreboard_replaces_the_live_one_on_its_game() {
        let mut history = History::default();
        history.record(played(20, 7));
        history.record(GameRecord { ended_at: 2_000, game_id: Some(43), ..played(20, 7) });
        let mut teams: Teams = Default::default();
        teams[1].players.push(Line { gold: Some(9_000), ..line("Zed", 4) });

        assert!(history.keep_teams(42, teams.clone()));
        assert!(history.keep_teams(42, teams.clone()), "again, to the same end");
        assert!(!history.keep_teams(7, teams.clone()), "a game not kept");
        assert_eq!(history.games[0].teams, Some(teams));
        assert_eq!(history.games[1].teams, Some(Teams::default()), "the other game keeps its own");
    }

    #[test]
    fn a_game_whose_end_was_not_seen_takes_its_result_from_the_scoreboard_kept_since() {
        let ended = |mine: bool| -> Teams {
            let side = |won, me| Team { won: Some(won), players: vec![Line { me, ..line("Ahri", 4) }] };
            [side(!mine, false), side(mine, true)]
        };
        let unseen = |game_id: u32| GameRecord {
            ended_at: game_id.into(),
            game_id: Some(game_id.into()),
            won: None,
            ..played(20, 7)
        };
        let mut history = History::default();
        history.record(unseen(1));
        history.record(GameRecord { teams: None, ..unseen(2) });
        history.record(GameRecord { won: Some(true), ..unseen(3) });
        history.record(GameRecord { teams: Some(ended(true)), ..unseen(4) });

        assert!(history.keep_teams(1, ended(false)));
        assert!(history.fill_teams(2, ended(true)));
        assert!(history.keep_teams(3, ended(false)));
        let won: Vec<_> = history.games.iter().map(|g| g.won).collect();
        assert_eq!(won, [Some(false), Some(true), Some(true), None], "the result the game itself showed stays");

        // A game saved before the scoreboard told the result reads with it.
        let path = std::env::temp_dir().join(format!("crit-history-{}.json", std::process::id()));
        history.save(&path).unwrap();
        let read = History::load(&path);
        std::fs::remove_file(&path).unwrap();
        assert_eq!(read.games[3].won, Some(true));
        assert_eq!(read.games[..3], history.games[..3]);
    }

    #[test]
    fn a_tape_keeps_the_players_kills_as_the_game_last_announced_them() {
        use lcu::live::Kill;
        let mut tape = Tape::default();
        let mut game = snapshot(400.0, 40, vec![]);
        game.my_kills = Kills { name: "Me".into(), each: vec![Kill { at: 322.0, streak: 1, ace: false }] };
        tape.update(&game);
        game.game_time = 700.0;
        game.my_kills.each.push(Kill { at: 659.0, streak: 2, ace: true });
        tape.update(&game);

        let kept = tape.finish(Ended { at: 1, ..Ended::default() }).unwrap();
        assert_eq!(kept.kills, Some(game.my_kills));
        let saved = serde_json::to_value(&kept).unwrap();
        assert_eq!(saved["kills"]["each"][1], serde_json::json!({ "at": 659.0, "streak": 2, "ace": true }));
        let mut older = saved;
        older.as_object_mut().unwrap().remove("kills");
        assert_eq!(serde_json::from_value::<GameRecord>(older).unwrap().kills, None, "a game kept before kills were");
    }

    #[test]
    fn a_loss_given_up_before_a_full_team_can_counts_for_nothing() {
        let lost = |seconds, mode| GameRecord { won: Some(false), seconds, mode, ..played(20, 7) };
        assert_eq!(lost(512, GameMode::Rift).counted().won, None, "a teammate left: forgiven");
        assert_eq!(lost(900, GameMode::Rift).counted().won, Some(false), "given up at 15:00 with everyone");
        assert_eq!(lost(512, GameMode::Aram).counted().won, Some(false), "another mode gives up when it likes");
        let won = GameRecord { seconds: 512, ..played(20, 7) };
        assert_eq!(won.counted().won, Some(true), "the win the other team's leaver gave still counts");
    }

    #[test]
    fn a_tape_keeps_the_feed_and_every_kill_and_the_longer_telling_when_the_game_is_rejoined() {
        use lcu::live::Objective;
        let stolen = Moment::Objective { at: 900, objective: Objective::Baron, ours: true, stolen: true, count: 1 };
        let kill = |at| TeamKill { at, ours: true, mine: false, who: vec![6, 2], spot: None };
        let mut tape = Tape::default();
        let mut game = snapshot(1_000.0, 40, vec![]);
        game.feed = vec![stolen.clone()];
        game.kills = vec![kill(300_000), kill(302_000)];
        game.aces = vec![Ace { at: 302, ours: true }];
        tape.update(&game);
        // Rejoined: the feed starts over, and tells less than was seen.
        game.game_time = 1_100.0;
        game.feed = vec![];
        game.kills = vec![kill(1_050_000)];
        game.aces = vec![];
        tape.update(&game);

        let kept = tape.finish(Ended { at: 1, ..Ended::default() }).unwrap();
        assert_eq!(kept.feed, Some(vec![stolen]));
        assert_eq!(kept.team_kills, Some(vec![kill(300_000), kill(302_000)]));
        assert_eq!(kept.aces, Some(vec![Ace { at: 302, ours: true }]));
        let mut older = serde_json::to_value(&kept).unwrap();
        assert_eq!(older["feed"][0]["stolen"], true);
        older.as_object_mut().unwrap().retain(|key, _| key != "feed" && key != "team_kills" && key != "aces");
        let older: GameRecord = serde_json::from_value(older).unwrap();
        assert_eq!((older.feed, older.team_kills, older.aces), (None, None, None), "a game kept before any was");
    }

    #[test]
    fn the_match_history_fills_a_missing_or_live_scoreboard_but_never_replaces_the_end_of_game_one() {
        let mut history = History::default();
        history.record(GameRecord { teams: None, ..played(20, 7) });
        history.record(GameRecord { ended_at: 2_000, game_id: None, teams: None, ..played(20, 7) });
        let mut found: Teams = Default::default();
        found[0].players.push(Line { gold: Some(9_000), ..line("Ahri", 4) });

        assert!(history.games[0].wants_scoreboard());
        assert!(!history.games[1].wants_scoreboard(), "a game the client cannot be asked about");
        assert!(history.fill_teams(42, found.clone()));
        assert!(!history.games[0].wants_scoreboard());
        assert!(!history.fill_teams(42, Teams::default()), "again, to the same end");
        assert_eq!(history.games[0].teams, Some(found.clone()));
        assert!(!history.fill_teams(7, found.clone()), "a game not kept");

        let live = played(20, 7);
        assert!(live.teams.is_some() && live.wants_scoreboard(), "the live game's shows no gold");
        let mut ended = History::default();
        ended.record(live);
        assert!(ended.keep_teams(42, found.clone()));
        let mut fuller = found.clone();
        fuller[1].players.push(line("Zed", 2));
        assert!(!ended.fill_teams(42, fuller), "the end-of-game scoreboard stays");
        assert_eq!(ended.games[0].teams, Some(found));
    }

    #[test]
    fn a_line_read_elsewhere_is_the_players_by_puuid_or_else_by_champion() {
        let identity = |puuid: &str| Some(Identity { puuid: puuid.into(), region: crit_types::Region::Euw1 });
        let game = GameRecord { player: identity("puuid-me"), ..played(20, 7) };
        assert!(game.is_mine("puuid-me", "Zed"));
        assert!(!game.is_mine("puuid-someone", "Ahri"));
        assert!(game.is_mine("", "Ahri"), "a line without a PUUID");
        let unknown = GameRecord { player: None, ..played(20, 7) };
        assert!(unknown.is_mine("puuid-someone", "Ahri") && !unknown.is_mine("puuid-me", "Zed"));
    }

    #[test]
    fn a_players_games_are_their_accounts_and_the_unowned_ones_while_no_other_account_played_here() {
        let on = |puuid: &str, ended_at| GameRecord {
            ended_at,
            player: Some(Identity { puuid: puuid.into(), region: crit_types::Region::Euw1 }),
            ..played(20, 7)
        };
        let of = |history: &History, owner| history.of(owner).map(|g| g.ended_at).collect::<Vec<_>>();
        let mut history = History { games: vec![GameRecord { ended_at: 1, ..played(20, 7) }, on("me", 2)] };
        assert_eq!(of(&history, Some("me")), [1, 2], "a game without an account is theirs while they play alone");
        assert_eq!(of(&history, Some("someone")), [0i64; 0], "a new account has none of the games before it");

        history.games.push(on("someone", 3));
        assert_eq!(of(&history, Some("me")), [2], "with two accounts here, only the games that name theirs");
        assert_eq!(of(&history, Some("someone")), [3]);
        assert_eq!(of(&history, None), [1, 2, 3], "every game before the client has shown a player");
    }

    #[test]
    fn remakes_and_empty_tapes_are_not_kept() {
        let mut tape = Tape::default();
        tape.update(&snapshot(200.0, 10, vec![]));
        assert_eq!(tape.finish(Ended { at: 1, ..Ended::default() }), None);
        assert_eq!(Tape::default().finish(Ended { at: 1, ..Ended::default() }), None);
    }

    #[test]
    fn the_history_survives_restarts_and_keeps_the_latest_games() {
        let dir = std::env::temp_dir().join(format!("crit-history-{}", std::process::id()));
        let path = history_path(&dir);
        let mut history = History::load(&path);
        for ended_at in 0..i64::try_from(KEPT + 3).unwrap() {
            history.record(GameRecord { ended_at, ..played(6, 5) });
        }
        history.save(&path).unwrap();

        let reopened = History::load(&path);
        assert_eq!(reopened.games.len(), KEPT);
        assert_eq!(reopened.games.first().map(|g| g.ended_at), Some(3));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn races_the_fastest_full_clear_on_the_same_champion() {
        let mut history = History::default();
        let cleared = |ended_at, champion: &str, offset: f64| GameRecord {
            ended_at,
            champion: champion.into(),
            first_clear: (1..=6).map(|i| 90.0 + f64::from(i) * 20.0 + offset).collect(),
            ..played(20, 6)
        };
        history.record(cleared(1, "LeeSin", 5.0));
        history.record(cleared(2, "LeeSin", -3.0));
        history.record(cleared(3, "Vi", -30.0));
        history.record(GameRecord { ended_at: 4, champion: "LeeSin".into(), first_clear: vec![50.0], ..played(20, 6) });
        assert_eq!(history.fastest_clear(None, "LeeSin").map(|g| g.ended_at), Some(2));

        assert_eq!(
            history.split(None, "LeeSin", &[108.0, 128.5], false),
            Split { camp: 2, at: 128.5, best: Some(127.0), goal: Some(207.0), over: false }
        );
    }

    #[test]
    fn a_clear_kept_before_only_the_first_counted_is_not_read() {
        let json = serde_json::to_value(played(20, 6)).unwrap();
        let mut old = json.as_object().unwrap().clone();
        old.remove("first_clear");
        old.insert("clear".into(), serde_json::json!([0.6, 90.8, 111.1, 118.2, 144.6, 164.8, 168.9]));
        let game: GameRecord = serde_json::from_value(old.into()).unwrap();
        assert_eq!(game.first_clear, Vec::<f64>::new());
    }
}
