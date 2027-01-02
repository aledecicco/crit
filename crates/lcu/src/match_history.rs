//! The client's own match history: the player's latest games, and both teams of a past game, as
//! Riot's match history keeps them, read through the client, so neither needs the Crit server or
//! the end-of-game screen.
//!
//! The shapes come from the client's schema for patch 16.21 (`LolMatchHistoryMatchHistoryList`,
//! whose games are `LolMatchHistoryMatchHistoryGame`) and have not yet been checked against a
//! recording.

use std::cmp::Reverse;

use crit_types::{ChampionId, GameMode, MatchSummary, Region, RiotId, Role, TeamKill};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::import::{Error, Rest};
use crate::live::{Moment, Objective};
use crate::scoreboard::{self, Line, Team, Teams};

/// Where the client answers game `game_id` of its match history.
#[must_use]
pub fn uri(game_id: u64) -> String {
    format!("/lol-match-history/v1/games/{game_id}")
}

/// Where the client lists the signed-in player's latest games: the page its own match history shows.
pub const LATEST_URI: &str = "/lol-match-history/v1/products/lol/current-summoner/matches?begIndex=0&endIndex=20";

/// The client's list of the player's games, each holding only the player's own line.
#[derive(Deserialize)]
struct RawList {
    games: RawGames,
}

#[derive(Deserialize)]
struct RawGames {
    #[serde(default)]
    games: Vec<Value>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawListed {
    game_id: u64,
    platform_id: String,
    /// When the game started, in Unix milliseconds.
    game_creation: i64,
    /// In seconds.
    game_duration: u32,
    queue_id: u16,
    #[serde(default)]
    map_id: u16,
    #[serde(default)]
    game_type: String,
    participants: Vec<RawParticipant>,
    #[serde(default)]
    participant_identities: Vec<RawIdentity>,
}

/// The only map whose games have roles.
const SUMMONERS_RIFT: u16 = 11;

/// A team on Summoner's Rift can give up before this many seconds only when one of its players
/// left the game: the loss is forgiven, and counts for nothing like a remake.
pub const EARLIEST_SURRENDER: u32 = 15 * 60;

/// Whether a game counts for neither side: a remake, or a loss on Summoner's Rift given up before
/// a team can give up with all its players.
fn uncounted(stats: &RawStats, map_id: u16, seconds: u32) -> bool {
    stats.game_ended_in_early_surrender || (map_id == SUMMONERS_RIFT && !stats.win && seconds < EARLIEST_SURRENDER)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Raw {
    participants: Vec<RawParticipant>,
    #[serde(default)]
    participant_identities: Vec<RawIdentity>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawParticipant {
    participant_id: u32,
    /// 100 for blue, 200 for red.
    team_id: u16,
    champion_id: u32,
    #[serde(default)]
    spell1_id: u32,
    #[serde(default)]
    spell2_id: u32,
    stats: RawStats,
    #[serde(default)]
    timeline: RawTimeline,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawStats {
    win: bool,
    champ_level: u8,
    kills: u16,
    deaths: u16,
    assists: u16,
    total_minions_killed: u32,
    neutral_minions_killed: u32,
    gold_earned: Option<u32>,
    total_damage_dealt_to_champions: Option<u32>,
    total_damage_taken: Option<u32>,
    damage_dealt_to_turrets: Option<u32>,
    damage_dealt_to_objectives: Option<u32>,
    vision_score: Option<u32>,
    wards_placed: Option<u32>,
    wards_killed: Option<u32>,
    #[serde(default)]
    item0: u32,
    #[serde(default)]
    item1: u32,
    #[serde(default)]
    item2: u32,
    #[serde(default)]
    item3: u32,
    #[serde(default)]
    item4: u32,
    #[serde(default)]
    item5: u32,
    #[serde(default)]
    item6: u32,
    /// A remake: surrendered early, before the game counted.
    #[serde(default)]
    game_ended_in_early_surrender: bool,
}

/// Where the history places a player: `lane` such as `MIDDLE` or `BOTTOM`, and `role` such as
/// `SOLO` or `DUO_SUPPORT`, read from how they played rather than what they picked.
#[derive(Deserialize, Default)]
struct RawTimeline {
    #[serde(default)]
    lane: String,
    #[serde(default)]
    role: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawIdentity {
    participant_id: u32,
    player: RawPlayer,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawPlayer {
    #[serde(default)]
    puuid: String,
    #[serde(default)]
    game_name: String,
    #[serde(default)]
    tag_line: String,
}

/// One player on the signed-in player's side of a past game.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Sided {
    pub puuid: String,
    /// The game name of their Riot ID, as the history had it.
    pub name: String,
    /// The tag of their Riot ID; empty in sides kept before it was.
    #[serde(default)]
    pub tag: String,
    pub champion: ChampionId,
    pub role: Option<Role>,
}

/// The signed-in player's side of a past game: who they played it with, and how it went.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Side {
    pub game_id: u64,
    /// Unix time in milliseconds; 0 when the history does not say.
    pub started_at: i64,
    pub won: bool,
    /// Ended without counting: a remake, or a loss forgiven because a teammate left.
    pub remake: bool,
    pub me: Sided,
    /// The teammates the history names. A bot, or a player it does not name, is left out.
    pub with: Vec<Sided>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawSided {
    game_id: u64,
    #[serde(default)]
    game_creation: i64,
    #[serde(default)]
    game_duration: u32,
    #[serde(default)]
    map_id: u16,
    #[serde(default)]
    game_type: String,
    participants: Vec<RawParticipant>,
    #[serde(default)]
    participant_identities: Vec<RawIdentity>,
}

/// The side of `game`, as the client's match history answers one, that the player `puuid` was
/// on. `None` for a custom game, a game of another shape, or one the player is not named in.
#[must_use]
pub fn side(game: &Value, puuid: &str) -> Option<Side> {
    let raw = RawSided::deserialize(game).ok()?;
    if raw.game_type == "CUSTOM_GAME" || puuid.is_empty() {
        return None;
    }
    let sided = |p: &RawParticipant| {
        let player = &raw.participant_identities.iter().find(|i| i.participant_id == p.participant_id)?.player;
        (!player.puuid.is_empty()).then(|| Sided {
            puuid: player.puuid.clone(),
            name: player.game_name.clone(),
            tag: player.tag_line.clone(),
            champion: ChampionId(p.champion_id),
            role: role(&p.timeline),
        })
    };
    let mine = raw.participants.iter().find(|p| sided(p).is_some_and(|s| s.puuid == puuid))?;
    let with = raw
        .participants
        .iter()
        .filter(|p| p.team_id == mine.team_id && p.participant_id != mine.participant_id)
        .filter_map(sided)
        .collect();
    Some(Side {
        game_id: raw.game_id,
        started_at: raw.game_creation,
        won: mine.stats.win,
        remake: uncounted(&mine.stats, raw.map_id, raw.game_duration),
        me: sided(mine)?,
        with,
    })
}

/// The player `puuid` and the enemy who played their role in `game`, as the client's match
/// history answers one. `None` for a custom game, a game without roles, or when the history does
/// not name the enemy.
#[must_use]
pub fn laners(game: &Value, puuid: &str) -> Option<(Sided, Sided)> {
    let raw = RawSided::deserialize(game).ok()?;
    if raw.game_type == "CUSTOM_GAME" || puuid.is_empty() {
        return None;
    }
    let player = |p: &RawParticipant| {
        raw.participant_identities.iter().find(|i| i.participant_id == p.participant_id).map(|i| &i.player)
    };
    let sided = |p: &RawParticipant| {
        let player = player(p)?;
        Some(Sided {
            puuid: player.puuid.clone(),
            name: player.game_name.clone(),
            tag: player.tag_line.clone(),
            champion: ChampionId(p.champion_id),
            role: role(&p.timeline),
        })
    };
    let mine = raw.participants.iter().find(|p| player(p).is_some_and(|id| id.puuid == puuid))?;
    let lane = role(&mine.timeline)?;
    let theirs = raw.participants.iter().find(|p| p.team_id != mine.team_id && role(&p.timeline) == Some(lane))?;
    let theirs = sided(theirs).filter(|s| !s.puuid.is_empty())?;
    Some((sided(mine)?, theirs))
}

/// The ids of the games in a list the client answered.
#[must_use]
pub fn listed_ids(list: &Value) -> Vec<u64> {
    let Ok(list) = RawList::deserialize(list) else { return Vec::new() };
    list.games.games.iter().filter_map(|g| g.get("gameId")?.as_u64()).collect()
}

/// Game `game_id` from the client's match history. `None` when the history does not have it,
/// as for a game it has not filed yet.
///
/// # Errors
/// When the client cannot be reached.
pub async fn game(rest: &Rest, game_id: u64) -> Result<Option<Value>, Error> {
    let response = rest.request(reqwest::Method::GET, &uri(game_id)).send().await?;
    if !response.status().is_success() {
        return Ok(None);
    }
    Ok(Some(response.json().await?))
}

/// Where the client answers the minutes of game `game_id` of its match history.
#[must_use]
pub fn timeline_uri(game_id: u64) -> String {
    format!("/lol-match-history/v1/game-timelines/{game_id}")
}

/// The minutes of game `game_id` from the client's match history. `None` when the history does
/// not have them, as for a game it has not filed yet or no longer keeps.
///
/// # Errors
/// When the client cannot be reached.
pub async fn timeline(rest: &Rest, game_id: u64) -> Result<Option<Value>, Error> {
    let response = rest.request(reqwest::Method::GET, &timeline_uri(game_id)).send().await?;
    if !response.status().is_success() {
        return Ok(None);
    }
    Ok(Some(response.json().await?))
}

#[derive(Deserialize)]
struct RawMinutes {
    frames: Vec<RawFrame>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawFrame {
    /// Milliseconds since the game started.
    timestamp: u64,
    #[serde(default)]
    participant_frames: std::collections::HashMap<String, RawParticipantFrame>,
    #[serde(default)]
    events: Vec<RawEvent>,
}

/// Something that happened in a game, as Riot's record of it tells: a champion killed, a
/// building destroyed or an epic monster taken. Anything else is read and left out.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawEvent {
    #[serde(rename = "type", default)]
    kind: String,
    /// Milliseconds since the game started.
    #[serde(default)]
    timestamp: u64,
    /// The participant who did it; 0 when no champion did.
    #[serde(default)]
    killer_id: u32,
    #[serde(default)]
    victim_id: u32,
    #[serde(default)]
    assisting_participant_ids: Vec<u32>,
    /// Of a building, the team that lost it.
    #[serde(default)]
    team_id: u16,
    #[serde(default)]
    building_type: String,
    #[serde(default)]
    monster_type: String,
    #[serde(default)]
    monster_sub_type: String,
    #[serde(default)]
    position: Option<RawPosition>,
}

#[derive(Deserialize)]
struct RawPosition {
    x: i32,
    y: i32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawParticipantFrame {
    participant_id: u32,
    total_gold: i32,
    #[serde(default)]
    current_gold: i32,
    #[serde(default)]
    level: u8,
    #[serde(default)]
    minions_killed: u32,
    #[serde(default)]
    jungle_minions_killed: u32,
}

/// The player's team's gold minus the enemy's at each minute of `game`, then at its end, from the
/// `minutes` the client's match history answers for it: what Riot's record of the game gives as
/// its gold lead. `me(puuid, champion)` picks out the player. `None` for a game of another shape,
/// one the player is not in, or minutes that count no one's gold.
#[must_use]
pub fn gold_lead(game: &Value, minutes: &Value, me: impl Fn(&str, ChampionId) -> bool) -> Option<Vec<i32>> {
    let raw = Raw::deserialize(game).ok()?;
    let frames = RawMinutes::deserialize(minutes).ok()?.frames;
    let puuid = |id: u32| {
        raw.participant_identities.iter().find(|i| i.participant_id == id).map_or("", |i| i.player.puuid.as_str())
    };
    let mine = raw.participants.iter().find(|p| me(puuid(p.participant_id), ChampionId(p.champion_id)))?.team_id;
    let ours = |id: u32| raw.participants.iter().find(|p| p.participant_id == id).map(|p| p.team_id == mine);
    let lead: Vec<i32> = frames
        .iter()
        .filter(|f| f.timestamp > 0 && !f.participant_frames.is_empty())
        .map(|f| {
            f.participant_frames
                .values()
                .filter_map(|p| Some(if ours(p.participant_id)? { p.total_gold } else { -p.total_gold }))
                .sum()
        })
        .collect();
    (!lead.is_empty()).then_some(lead)
}

/// One of a game's ten players, by the number the game's kills know them by.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Cast {
    pub id: u8,
    /// Their champion, by Data Dragon id.
    pub champion: String,
    /// On the player's team.
    pub ours: bool,
    /// The player themself.
    pub me: bool,
}

/// One objective a team took, with the players the record credits it to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Taken {
    /// Seconds since the game started.
    pub at: u32,
    /// Taken by the player's team.
    pub ours: bool,
    /// Who took it, then who helped, by the numbers the game's kills know them by. Empty when
    /// minions did.
    pub who: Vec<u8>,
}

/// What the client's match history tells of a game minute by minute, as a recorded game keeps it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Told {
    /// Everyone in the game whose champion is known, by the numbers `team_kills` names them with.
    pub cast: Vec<Cast>,
    /// The player's team's gold minus the enemy's at each minute, then at the end.
    pub gold_lead: Option<Vec<i32>>,
    /// Every champion killed, with who was in each kill and where.
    pub team_kills: Vec<TeamKill>,
    /// The player's takedowns and every objective, as the running game's kill feed tells them.
    /// It says of no monster that it was stolen: Riot's record does not.
    pub feed: Vec<Moment>,
    /// Every objective with who took it, in order.
    pub taken: Vec<Taken>,
}

/// Seconds between two voidgrubs one team took as one camp.
const VOIDGRUBS_TOGETHER: u32 = 30;

/// How long after one of the player's kills the next still counts toward a multikill, in
/// milliseconds; the game waits longer for the fifth.
const MULTIKILL_GAP: u64 = 10_000;
const PENTA_GAP: u64 = 30_000;

fn monster(kind: &str, element: &str) -> Option<Objective> {
    Some(match (kind, element) {
        ("BARON_NASHOR", _) => Objective::Baron,
        ("RIFTHERALD", _) => Objective::Herald,
        ("HORDE", _) => Objective::Voidgrub,
        ("DRAGON", "AIR_DRAGON") => Objective::CloudDragon,
        ("DRAGON", "FIRE_DRAGON") => Objective::InfernalDragon,
        ("DRAGON", "WATER_DRAGON") => Objective::OceanDragon,
        ("DRAGON", "EARTH_DRAGON") => Objective::MountainDragon,
        ("DRAGON", "HEXTECH_DRAGON") => Objective::HextechDragon,
        ("DRAGON", "CHEMTECH_DRAGON") => Objective::ChemtechDragon,
        ("DRAGON", "ELDER_DRAGON") => Objective::ElderDragon,
        ("DRAGON", _) => Objective::Dragon,
        _ => return None,
    })
}

/// A game from the `minutes` the client's match history answers for it: its gold, every kill and
/// the kill feed from the player's side. `me(puuid, champion)` picks out the player and `slug`
/// names a champion. `None` for a game of another shape or one the player is not in.
#[must_use]
pub fn told(
    game: &Value,
    minutes: &Value,
    me: impl Fn(&str, ChampionId) -> bool,
    slug: impl Fn(ChampionId) -> Option<String>,
) -> Option<Told> {
    let raw = Raw::deserialize(game).ok()?;
    let frames = RawMinutes::deserialize(minutes).ok()?.frames;
    let puuid = |id: u32| {
        raw.participant_identities.iter().find(|i| i.participant_id == id).map_or("", |i| i.player.puuid.as_str())
    };
    let player = raw.participants.iter().find(|p| me(puuid(p.participant_id), ChampionId(p.champion_id)))?;
    let (mine, team) = (player.participant_id, player.team_id);
    let of = |id: u32| raw.participants.iter().find(|p| p.participant_id == id);
    let seconds = |at: u64| u32::try_from(at / 1000).unwrap_or(u32::MAX);
    let mut events: Vec<&RawEvent> = frames.iter().flat_map(|f| &f.events).collect();
    events.sort_by_key(|e| e.timestamp);

    let (mut team_kills, mut feed, mut taken) = (Vec::new(), Vec::new(), Vec::new());
    // Who the record credits an objective to: the taker, then the helpers, of the side that took it.
    let credited = |e: &RawEvent, ours: bool| -> Vec<u8> {
        [e.killer_id]
            .into_iter()
            .chain(e.assisting_participant_ids.iter().copied())
            .filter(|&id| of(id).is_some_and(|p| (p.team_id == team) == ours))
            .filter_map(|id| u8::try_from(id).ok())
            .collect()
    };
    // The player's kills so far that each fell within the gap of the one before.
    let mut run: (u64, u8) = (0, 0);
    for e in events {
        match e.kind.as_str() {
            "CHAMPION_KILL" => {
                let Some(victim) = of(e.victim_id) else { continue };
                let who: Vec<u32> = [e.victim_id]
                    .into_iter()
                    .chain((e.killer_id > 0).then_some(e.killer_id))
                    .chain(e.assisting_participant_ids.iter().copied())
                    .collect();
                team_kills.push(TeamKill {
                    at: e.timestamp,
                    ours: victim.team_id != team,
                    mine: who.contains(&mine),
                    who: who.iter().filter_map(|&id| u8::try_from(id).ok()).collect(),
                    spot: e.position.as_ref().map(|p| [p.x, p.y]),
                });
                let Some(name) = slug(ChampionId(victim.champion_id)) else { continue };
                if e.killer_id == mine {
                    let gap = if run.1 == 4 { PENTA_GAP } else { MULTIKILL_GAP };
                    run = if run.1 > 0 && run.1 < 5 && e.timestamp - run.0 <= gap {
                        (e.timestamp, run.1 + 1)
                    } else {
                        (e.timestamp, 1)
                    };
                    feed.push(Moment::Kill { at: seconds(e.timestamp), victim: name, streak: run.1, ace: false });
                } else if e.assisting_participant_ids.contains(&mine) {
                    feed.push(Moment::Assist { at: seconds(e.timestamp), victim: name });
                }
            }
            "BUILDING_KILL" => {
                let objective =
                    if e.building_type == "INHIBITOR_BUILDING" { Objective::Inhibitor } else { Objective::Tower };
                let (at, ours) = (seconds(e.timestamp), e.team_id != team);
                taken.push(Taken { at, ours, who: credited(e, ours) });
                feed.push(Moment::Objective { at, objective, ours, stolen: false, count: 1 });
            }
            "ELITE_MONSTER_KILL" => {
                let (Some(objective), Some(killer)) = (monster(&e.monster_type, &e.monster_sub_type), of(e.killer_id))
                else {
                    continue;
                };
                let (at, ours) = (seconds(e.timestamp), killer.team_id == team);
                taken.push(Taken { at, ours, who: credited(e, ours) });
                // Voidgrubs one team took together are one line, as the running game's feed has them.
                if let Some(Moment::Objective { at: last, objective: Objective::Voidgrub, ours: theirs, count, .. }) =
                    feed.last_mut()
                    && objective == Objective::Voidgrub
                    && *theirs == ours
                    && at - *last <= VOIDGRUBS_TOGETHER
                {
                    (*last, *count) = (at, *count + 1);
                    continue;
                }
                feed.push(Moment::Objective { at, objective, ours, stolen: false, count: 1 });
            }
            _ => {}
        }
    }
    let cast = raw
        .participants
        .iter()
        .filter_map(|p| {
            Some(Cast {
                id: u8::try_from(p.participant_id).ok()?,
                champion: slug(ChampionId(p.champion_id))?,
                ours: p.team_id == team,
                me: p.participant_id == mine,
            })
        })
        .collect();
    Some(Told { cast, gold_lead: gold_lead(game, minutes, me), team_kills, feed, taken })
}

/// The signed-in player's latest games as the client's match history lists them.
///
/// # Errors
/// When the client cannot be reached or does not answer.
pub async fn latest(rest: &Rest) -> Result<Value, Error> {
    Ok(rest.request(reqwest::Method::GET, LATEST_URI).send().await?.error_for_status()?.json().await?)
}

/// The player's games in a list the client answered, newest first, each as Riot's list of a
/// player's games gives it: their own line, with a match-v5 id. `puuid` picks the player out where
/// a game names more than one. Custom games are left out, as Riot's list leaves them out, and so is
/// a game of another shape or on a platform Crit does not know.
#[must_use]
pub fn summaries(list: &Value, puuid: &str) -> Vec<MatchSummary> {
    let Ok(list) = RawList::deserialize(list) else { return Vec::new() };
    let mut games: Vec<MatchSummary> =
        list.games.games.iter().filter_map(|g| summary(&RawListed::deserialize(g).ok()?, puuid)).collect();
    games.sort_by_key(|g| Reverse(g.started_at));
    games
}

fn summary(game: &RawListed, puuid: &str) -> Option<MatchSummary> {
    if game.game_type == "CUSTOM_GAME" {
        return None;
    }
    let region: Region = serde_json::from_value(game.platform_id.to_uppercase().into()).ok()?;
    let named = game.participant_identities.iter().find(|i| !puuid.is_empty() && i.player.puuid == puuid);
    let p = match (named, game.participants.as_slice()) {
        (Some(id), all) => all.iter().find(|p| p.participant_id == id.participant_id)?,
        (None, [only]) => only,
        (None, _) => return None,
    };
    let s = &p.stats;
    Some(MatchSummary {
        id: format!("{}_{}", region.as_str(), game.game_id),
        queue_id: game.queue_id,
        started_at: game.game_creation,
        duration_seconds: game.game_duration,
        champion: ChampionId(p.champion_id),
        role: if game.map_id == SUMMONERS_RIFT { role(&p.timeline) } else { None },
        win: s.win,
        remake: uncounted(s, game.map_id, game.game_duration),
        kills: s.kills,
        deaths: s.deaths,
        assists: s.assists,
        creep_score: s.total_minions_killed + s.neutral_minions_killed,
        items: [s.item0, s.item1, s.item2, s.item3, s.item4, s.item5, s.item6],
        summoner_spells: [p.spell1_id, p.spell2_id],
    })
}

/// Both teams of a game from the client's match history, blue side first, each from top to
/// support as far as the history can place them, champions named by `slug`. `me(puuid, champion)`
/// picks out the local player. `None` for a game of another shape, or naming a champion `slug` does
/// not know.
#[must_use]
pub fn teams(
    game: &Value,
    slug: impl Fn(ChampionId) -> Option<String>,
    me: impl Fn(&str, &str) -> bool,
) -> Option<Teams> {
    let raw = Raw::deserialize(game).ok()?;
    let player = |id: u32| raw.participant_identities.iter().find(|i| i.participant_id == id).map(|i| &i.player);
    let lines = raw
        .participants
        .iter()
        .map(|p| Some((p.team_id, p.stats.win, line(p, player(p.participant_id), &slug, &me)?)))
        .collect::<Option<Vec<_>>>()?;
    let team = |side: u16| {
        let mut players: Vec<Line> = lines.iter().filter(|(t, ..)| *t == side).map(|(.., l)| l.clone()).collect();
        let won = lines.iter().find(|(t, ..)| *t == side).map(|(_, won, _)| *won)?;
        scoreboard::by_role(&mut players);
        Some(Team { won: Some(won), players })
    };
    Some([team(100)?, team(200)?])
}

fn line(
    p: &RawParticipant,
    player: Option<&RawPlayer>,
    slug: impl Fn(ChampionId) -> Option<String>,
    me: impl Fn(&str, &str) -> bool,
) -> Option<Line> {
    let champion = slug(ChampionId(p.champion_id))?;
    let riot_id = player
        .filter(|id| !id.game_name.is_empty() && !id.tag_line.is_empty())
        .map(|id| RiotId { game_name: id.game_name.clone(), tag_line: id.tag_line.clone() });
    let s = &p.stats;
    let spells = [p.spell1_id, p.spell2_id];
    Some(Line {
        me: me(player.map_or("", |id| id.puuid.as_str()), &champion),
        riot_id,
        champion,
        role: role(&p.timeline),
        level: s.champ_level,
        kills: s.kills,
        deaths: s.deaths,
        assists: s.assists,
        cs: s.total_minions_killed + s.neutral_minions_killed,
        gold: s.gold_earned,
        damage: s.total_damage_dealt_to_champions,
        damage_taken: s.total_damage_taken,
        damage_turrets: s.damage_dealt_to_turrets,
        damage_objectives: s.damage_dealt_to_objectives,
        vision: s.vision_score,
        wards_placed: s.wards_placed,
        wards_killed: s.wards_killed,
        items: [s.item0, s.item1, s.item2, s.item3, s.item4, s.item5, s.item6],
        spells: (spells != [0, 0]).then_some(spells),
        // The history keeps no skins.
        skin: None,
    })
}

/// The role the history's lane and role point to; `None` where it could not place the player.
fn role(timeline: &RawTimeline) -> Option<Role> {
    match timeline.lane.to_ascii_uppercase().as_str() {
        "TOP" => Some(Role::Top),
        "JUNGLE" => Some(Role::Jungle),
        "MIDDLE" | "MID" => Some(Role::Middle),
        "BOTTOM" | "BOT" if timeline.role.to_ascii_uppercase().contains("SUPPORT") => Some(Role::Utility),
        "BOTTOM" | "BOT" => Some(Role::Bottom),
        _ => None,
    }
}

/// The id of each game in a list the client answered, with when it ended in Unix milliseconds,
/// as its start and its length tell.
#[must_use]
pub fn listed_ends(list: &Value) -> Vec<(u64, i64)> {
    let Ok(list) = RawList::deserialize(list) else { return Vec::new() };
    let listed = |g: &Value| {
        let seconds = g.get("gameDuration")?.as_i64()?;
        Some((g.get("gameId")?.as_u64()?, g.get("gameCreation")?.as_i64()? + seconds * 1000))
    };
    list.games.games.iter().filter_map(listed).collect()
}

/// Shorter games are remakes.
const SHORTEST_GAME: u32 = 5 * 60;
/// A minute of a game, in the milliseconds its record counts in.
const MINUTE: u64 = 60_000;

/// One of the player's deaths as Riot's record of a game tells it. Their level and gold, and the
/// killer's level, are as they stood at the minute before.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnseenDeath {
    /// Seconds since the game started.
    pub at: u32,
    /// `None` for a turret, minion or monster.
    pub killer: Option<ChampionId>,
    pub killer_level: Option<u8>,
    pub level: u8,
    /// The enemy champions credited, the killer first.
    pub by: Vec<ChampionId>,
    pub unspent_gold: u32,
    /// The killer's kills and deaths, this kill counted.
    pub killer_score: Option<(u16, u32)>,
}

/// A game the player was in as the client's match history alone tells it, for one that was not
/// followed as it was played.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Unseen {
    pub game_id: u64,
    /// Unix time in milliseconds.
    pub ended_at: i64,
    pub seconds: u32,
    pub mode: GameMode,
    /// The patch, as `16.24`.
    pub patch: Option<String>,
    pub champion: ChampionId,
    pub role: Option<Role>,
    /// The enemy in the player's role.
    pub opponent: Option<ChampionId>,
    pub won: bool,
    /// The player's CS by the end of each minute, from minute 1. Empty without the game's minutes.
    pub cs: Vec<u32>,
    /// Empty without the game's minutes.
    pub deaths: Vec<UnseenDeath>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawUnseen {
    game_id: u64,
    game_creation: i64,
    game_duration: u32,
    #[serde(default)]
    queue_id: i64,
    #[serde(default)]
    map_id: u16,
    #[serde(default)]
    game_mode: String,
    #[serde(default)]
    game_type: String,
    #[serde(default)]
    game_version: String,
    participants: Vec<RawParticipant>,
    #[serde(default)]
    participant_identities: Vec<RawIdentity>,
}

/// How participant `id` stood at a minute of a game.
fn stood(frame: &RawFrame, id: u32) -> Option<&RawParticipantFrame> {
    frame.participant_frames.values().find(|p| p.participant_id == id)
}

/// The game `game`, as the client's match history answers one, from the side of the player
/// `puuid`, with their CS and deaths from its `minutes` when the history has them. `None` for a
/// custom game, a remake, a game of another shape, or one the player is not named in.
#[must_use]
pub fn unseen(game: &Value, minutes: Option<&Value>, puuid: &str) -> Option<Unseen> {
    let raw = RawUnseen::deserialize(game).ok()?;
    if raw.game_type == "CUSTOM_GAME" || puuid.is_empty() || raw.game_duration < SHORTEST_GAME {
        return None;
    }
    let named = raw.participant_identities.iter().find(|i| i.player.puuid == puuid)?;
    let mine = raw.participants.iter().find(|p| p.participant_id == named.participant_id)?;
    if mine.stats.game_ended_in_early_surrender {
        return None;
    }
    let lane = if raw.map_id == SUMMONERS_RIFT { role(&mine.timeline) } else { None };
    let opponent = lane.and_then(|lane| {
        raw.participants.iter().find(|p| p.team_id != mine.team_id && role(&p.timeline) == Some(lane))
    });
    let champion =
        |id: u32| raw.participants.iter().find(|p| p.participant_id == id).map(|p| ChampionId(p.champion_id));
    let frames = minutes.and_then(|m| RawMinutes::deserialize(m).ok()).map_or_default(|m| m.frames);

    // The last frame is the game's end, wherever in a minute it fell.
    let cs = frames
        .iter()
        .enumerate()
        .skip(1)
        .take_while(|(i, frame)| frame.timestamp.abs_diff(*i as u64 * MINUTE) < MINUTE / 2)
        .map_while(|(_, frame)| stood(frame, mine.participant_id).map(|p| p.minions_killed + p.jungle_minions_killed))
        .collect();

    let kills = || frames.iter().flat_map(|f| &f.events).filter(|e| e.kind == "CHAMPION_KILL");
    let deaths = frames
        .iter()
        .enumerate()
        .flat_map(|(i, frame)| frame.events.iter().map(move |event| (i, event)))
        .filter(|(_, e)| e.kind == "CHAMPION_KILL" && e.victim_id == mine.participant_id)
        .map(|(i, death)| {
            let before = &frames[i.saturating_sub(1)];
            let me = stood(before, mine.participant_id);
            let killer = Some(death.killer_id).filter(|id| *id != 0);
            let score = |id: u32| {
                let until = || kills().filter(|k| k.timestamp <= death.timestamp);
                let got = u16::try_from(until().filter(|k| k.killer_id == id).count()).unwrap_or(u16::MAX);
                let lost = u32::try_from(until().filter(|k| k.victim_id == id).count()).unwrap_or(u32::MAX);
                (got, lost)
            };
            UnseenDeath {
                at: u32::try_from(death.timestamp / 1000).unwrap_or(u32::MAX),
                killer: killer.and_then(champion),
                killer_level: killer.and_then(|id| stood(before, id)).map(|p| p.level),
                level: me.map_or(1, |p| p.level),
                by: killer.iter().chain(&death.assisting_participant_ids).filter_map(|id| champion(*id)).collect(),
                unspent_gold: me.map_or(0, |p| u32::try_from(p.current_gold).unwrap_or(0)),
                killer_score: killer.map(score),
            }
        })
        .collect();

    let mut version = raw.game_version.split('.');
    let patch = version.next().filter(|major| !major.is_empty()).zip(version.next()).map(|(a, b)| format!("{a}.{b}"));
    Some(Unseen {
        game_id: raw.game_id,
        ended_at: raw.game_creation + i64::from(raw.game_duration) * 1000,
        seconds: raw.game_duration,
        mode: GameMode::of_queue(raw.queue_id)
            .unwrap_or_else(|| GameMode::of_game(&raw.game_mode, Some(u64::from(raw.map_id)))),
        patch,
        champion: ChampionId(mine.champion_id),
        role: lane,
        opponent: opponent.map(|p| ChampionId(p.champion_id)),
        won: mine.stats.win,
        cs,
        deaths,
    })
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use wiremock::matchers::{path, query_param};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    /// A game as the client's list holds it, with the player's line alone: Caps's Ahri, mid on red, won.
    fn listed(game_id: u64, created: i64) -> Value {
        json!({
            "gameId": game_id, "platformId": "EUW1", "gameCreation": created,
            "gameCreationDate": "2026-12-09T18:00:00.000Z", "gameDuration": 1694, "queueId": 420, "mapId": 11,
            "seasonId": 0, "gameVersion": "16.23.1", "gameMode": "CLASSIC", "gameType": "MATCHED_GAME",
            "endOfGameResult": "GameComplete",
            "participants": [participant(4, 200, 103, "MIDDLE", "SOLO")],
            "participantIdentities": [identity(4, "puuid-caps", "Caps")],
            "teams": []
        })
    }

    fn list(games: &[Value]) -> Value {
        json!({ "platformId": "EUW1", "accountId": 7, "games": {
            "gameIndexBegin": 0, "gameIndexEnd": 19, "gameBeginDate": "", "gameEndDate": "",
            "gameCount": games.len(), "games": games
        } })
    }

    fn ids(games: &[MatchSummary]) -> Vec<String> {
        games.iter().map(|g| g.id.clone()).collect()
    }

    #[test]
    fn reads_each_listed_game_as_the_players_own_line_newest_first() {
        let games = summaries(&list(&[listed(7_200_000_007, 1_000), listed(7_200_000_014, 2_000)]), "puuid-caps");
        assert_eq!(ids(&games), ["EUW1_7200000014", "EUW1_7200000007"]);
        assert_eq!(
            games[0],
            MatchSummary {
                id: "EUW1_7200000014".into(),
                queue_id: 420,
                started_at: 2_000,
                duration_seconds: 1694,
                champion: ChampionId(103),
                role: Some(Role::Middle),
                win: true,
                remake: false,
                kills: 5,
                deaths: 2,
                assists: 9,
                creep_score: 204,
                items: [3089, 3020, 0, 0, 0, 0, 3340],
                summoner_spells: [4, 14],
            }
        );
    }

    #[test]
    fn finds_the_player_by_puuid_in_a_game_that_names_everyone() {
        let mut everyone = listed(1, 1);
        everyone["participants"] = history()["participants"].clone();
        everyone["participantIdentities"] = history()["participantIdentities"].clone();
        let games = summaries(&list(&[everyone.clone()]), "puuid-someone");
        assert_eq!(games.iter().map(|g| (g.champion, g.role)).collect::<Vec<_>>(), [(ChampionId(62), Some(Role::Top))]);
        assert_eq!(summaries(&list(&[everyone]), "puuid-unknown"), [], "no line of the player's");
        assert_eq!(ids(&summaries(&list(&[listed(2, 2)]), "")), ["EUW1_2"], "a game with one line is theirs");
    }

    #[test]
    fn leaves_roles_to_summoners_rift_and_marks_a_remake() {
        let mut aram = listed(1, 2);
        aram["mapId"] = 12.into();
        aram["queueId"] = 450.into();
        let mut remake = listed(2, 1);
        remake["participants"][0]["stats"]["gameEndedInEarlySurrender"] = true.into();
        // Given up at 8:32, which a team can only do when a player of theirs left.
        let mut forgiven = listed(3, 0);
        forgiven["gameDuration"] = 512.into();
        forgiven["participants"][0]["stats"]["win"] = false.into();
        let mut stomp = forgiven.clone();
        stomp["gameId"] = 4.into();
        stomp["gameCreation"] = (-1).into();
        stomp["participants"][0]["stats"]["win"] = true.into();
        let mut short_aram = aram.clone();
        short_aram["gameId"] = 5.into();
        short_aram["gameCreation"] = (-2).into();
        short_aram["gameDuration"] = 512.into();
        short_aram["participants"][0]["stats"]["win"] = false.into();
        let games = summaries(&list(&[aram, remake, forgiven, stomp, short_aram]), "puuid-caps");
        assert_eq!(
            games.iter().map(|g| (g.queue_id, g.role, g.remake)).collect::<Vec<_>>(),
            [
                (450, None, false),
                (420, Some(Role::Middle), true),
                (420, Some(Role::Middle), true),
                (420, Some(Role::Middle), false),
                (450, None, false)
            ],
            "a short loss on the Rift counts for nothing; the win it gave the other team counts, and so does a short ARAM"
        );
    }

    #[test]
    fn leaves_out_custom_games_and_games_it_cannot_read() {
        let mut custom = listed(1, 1);
        custom["gameType"] = "CUSTOM_GAME".into();
        let mut pbe = listed(2, 2);
        pbe["platformId"] = "PBE1".into();
        let mut broken = listed(3, 3);
        broken.as_object_mut().unwrap().remove("gameCreation");
        let games = summaries(&list(&[custom, pbe, broken, listed(4, 4)]), "puuid-caps");
        assert_eq!(ids(&games), ["EUW1_4"]);
        assert_eq!(summaries(&json!({ "errorCode": "RPC_ERROR" }), "puuid-caps"), []);
    }

    #[tokio::test]
    async fn asks_the_client_for_the_page_of_latest_games_its_history_shows() {
        let server = MockServer::start().await;
        Mock::given(path("/lol-match-history/v1/products/lol/current-summoner/matches"))
            .and(query_param("begIndex", "0"))
            .and(query_param("endIndex", "20"))
            .respond_with(ResponseTemplate::new(200).set_body_json(list(&[listed(1, 1)])))
            .mount(&server)
            .await;
        let rest = Rest::new(server.uri(), "Basic x".into()).unwrap();
        assert_eq!(latest(&rest).await.unwrap(), list(&[listed(1, 1)]));

        let refusing = MockServer::start().await;
        assert!(latest(&Rest::new(refusing.uri(), "Basic x".into()).unwrap()).await.is_err(), "an error answer");
        let gone = Rest::new("http://127.0.0.1:9".into(), "Basic x".into()).unwrap();
        assert!(latest(&gone).await.is_err(), "no client");
    }

    const SLUGS: [(u32, &str); 4] = [(103, "Ahri"), (62, "MonkeyKing"), (222, "Jinx"), (412, "Thresh")];

    fn slug(id: ChampionId) -> Option<String> {
        SLUGS.iter().find(|(key, _)| *key == id.0).map(|(_, slug)| (*slug).to_owned())
    }

    fn participant(id: u32, team: u16, champion: u32, lane: &str, role: &str) -> Value {
        json!({
            "participantId": id, "teamId": team, "championId": champion, "spell1Id": 4, "spell2Id": 14,
            "highestAchievedSeasonTier": "EMERALD",
            "stats": {
                "win": team == 200, "champLevel": 16, "kills": 5, "deaths": 2, "assists": 9,
                "totalMinionsKilled": 180, "neutralMinionsKilled": 24, "goldEarned": 12_345,
                "totalDamageDealtToChampions": 23_874, "totalDamageTaken": 18_220, "visionScore": 21,
                "wardsPlaced": 11, "wardsKilled": 3, "item0": 3089, "item1": 3020, "item2": 0, "item3": 0,
                "item4": 0, "item5": 0, "item6": 3340, "pentaKills": 0
            },
            "timeline": { "participantId": id, "lane": lane, "role": role }
        })
    }

    fn identity(id: u32, puuid: &str, name: &str) -> Value {
        json!({ "participantId": id, "player": {
            "puuid": puuid, "gameName": name, "tagLine": if name.is_empty() { "" } else { "EUW" },
            "summonerName": "", "accountId": 7, "summonerId": 8, "platformId": "EUW1", "profileIcon": 1
        } })
    }

    /// A ranked game Ahri won on red: Wukong top and a bot Thresh on blue, Jinx and Ahri on red.
    fn history() -> Value {
        json!({
            "gameId": 7_200_000_014_u64, "gameDuration": 1694, "queueId": 420,
            "participants": [
                participant(1, 100, 412, "BOTTOM", "DUO_SUPPORT"),
                participant(2, 100, 62, "TOP", "SOLO"),
                participant(3, 200, 222, "BOTTOM", "DUO_CARRY"),
                participant(4, 200, 103, "MIDDLE", "SOLO"),
            ],
            "participantIdentities": [
                identity(1, "", ""),
                identity(2, "puuid-someone", "Someone"),
                identity(3, "puuid-rekkles", "Rekkles"),
                identity(4, "puuid-caps", "Caps"),
            ],
            "teams": [{ "teamId": 100, "win": "Fail" }, { "teamId": 200, "win": "Win" }]
        })
    }

    #[test]
    fn reads_both_teams_blue_side_first_with_every_number_the_history_keeps() {
        let [blue, red] = teams(&history(), slug, |puuid, _| puuid == "puuid-caps").unwrap();
        assert_eq!((blue.won, red.won), (Some(false), Some(true)));
        let lines = |t: &Team| t.players.iter().map(|p| (p.champion.clone(), p.role)).collect::<Vec<_>>();
        assert_eq!(lines(&blue), [("MonkeyKing".into(), Some(Role::Top)), ("Thresh".into(), Some(Role::Utility))]);
        assert_eq!(lines(&red), [("Ahri".into(), Some(Role::Middle)), ("Jinx".into(), Some(Role::Bottom))]);
        assert_eq!(
            red.players[0],
            Line {
                riot_id: Some(RiotId { game_name: "Caps".into(), tag_line: "EUW".into() }),
                champion: "Ahri".into(),
                role: Some(Role::Middle),
                level: 16,
                kills: 5,
                deaths: 2,
                assists: 9,
                cs: 204,
                gold: Some(12_345),
                damage: Some(23_874),
                damage_taken: Some(18_220),
                damage_turrets: None,
                damage_objectives: None,
                vision: Some(21),
                wards_placed: Some(11),
                wards_killed: Some(3),
                items: [3089, 3020, 0, 0, 0, 0, 3340],
                spells: Some([4, 14]),
                skin: None,
                me: true,
            }
        );
        assert_eq!(blue.players[1].riot_id, None, "a bot has no Riot ID");
        assert_eq!(blue.players.iter().chain(&red.players).filter(|p| p.me).count(), 1);
    }

    #[test]
    fn finds_the_player_by_champion_when_the_record_knows_no_puuid() {
        let [blue, red] = teams(&history(), slug, |_, champion| champion == "Ahri").unwrap();
        assert!(red.players[0].me);
        assert!(!blue.players.iter().chain(&red.players[1..]).any(|p| p.me));
    }

    #[test]
    fn leaves_out_what_the_history_does_not_say() {
        let mut data = history();
        let ahri = &mut data["participants"][3];
        for key in ["goldEarned", "totalDamageDealtToChampions", "visionScore", "wardsPlaced", "item1"] {
            ahri["stats"].as_object_mut().unwrap().remove(key);
        }
        ahri["spell1Id"] = 0.into();
        ahri["spell2Id"] = 0.into();
        ahri.as_object_mut().unwrap().remove("timeline");
        data.as_object_mut().unwrap().remove("participantIdentities");
        let [_, red] = teams(&data, slug, |_, _| false).unwrap();
        let line = red.players.iter().find(|p| p.champion == "Ahri").unwrap();
        assert_eq!((line.gold, line.damage, line.vision, line.wards_placed), (None, None, None, None));
        assert_eq!((line.spells, line.role, line.riot_id.as_ref()), (None, None, None));
        assert_eq!(line.items, [3089, 0, 0, 0, 0, 0, 3340]);
        assert_eq!(red.players.last().map(|p| p.champion.as_str()), Some("Ahri"), "a line without a role goes last");
    }

    #[test]
    fn a_game_without_every_players_score_or_both_teams_is_none() {
        let mut data = history();
        data["participants"][1]["stats"].as_object_mut().unwrap().remove("deaths");
        assert_eq!(teams(&data, slug, |_, _| false), None, "a line without deaths");
        let mut data = history();
        data["participants"][0]["championId"] = 950.into();
        assert_eq!(teams(&data, slug, |_, _| false), None, "a champion the catalog lacks");
        let mut data = history();
        for p in data["participants"].as_array_mut().unwrap() {
            p["teamId"] = 100.into();
        }
        assert_eq!(teams(&data, slug, |_, _| false), None, "one team");
        assert_eq!(teams(&json!({ "errorCode": "RPC_ERROR" }), slug, |_, _| false), None);
    }

    #[test]
    fn places_each_lane_and_role_the_history_names() {
        let placed = |lane: &str, role: &str| super::role(&RawTimeline { lane: lane.into(), role: role.into() });
        assert_eq!(placed("MID", "SOLO"), Some(Role::Middle));
        assert_eq!(placed("BOT", "SUPPORT"), Some(Role::Utility));
        assert_eq!(placed("bottom", "carry"), Some(Role::Bottom));
        assert_eq!(placed("JUNGLE", "NONE"), Some(Role::Jungle));
        assert_eq!(placed("NONE", "DUO"), None);
    }

    #[test]
    fn reads_the_side_the_player_was_on_and_who_was_with_them() {
        let read = side(&history(), "puuid-caps").unwrap();
        assert_eq!((read.game_id, read.won, read.remake), (7_200_000_014, true, false));
        assert_eq!((read.me.champion, read.me.role), (ChampionId(103), Some(Role::Middle)));
        let with: Vec<_> = read.with.iter().map(|s| (s.puuid.as_str(), s.name.as_str(), s.champion, s.role)).collect();
        assert_eq!(with, [("puuid-rekkles", "Rekkles", ChampionId(222), Some(Role::Bottom))]);
        // The other side's player has one teammate the history does not name, who is left out.
        assert_eq!(side(&history(), "puuid-someone").unwrap().with, []);
        assert_eq!(side(&history(), "puuid-nobody"), None);
        let mut custom = history();
        custom["gameType"] = "CUSTOM_GAME".into();
        assert_eq!(side(&custom, "puuid-caps"), None);
    }

    #[test]
    fn finds_the_enemy_in_the_players_role() {
        // Jinx on red played bottom; the Thresh across is a player the history does not name.
        assert_eq!(laners(&history(), "puuid-rekkles"), None);
        let mut named = history();
        named["participantIdentities"][0] = identity(1, "puuid-support", "Support");
        named["participants"][0]["timeline"] = json!({ "lane": "BOTTOM", "role": "DUO_CARRY" });
        let (mine, theirs) = laners(&named, "puuid-rekkles").unwrap();
        assert_eq!(
            (mine.champion, theirs.champion, theirs.name.as_str()),
            (ChampionId(222), ChampionId(412), "Support")
        );
        assert_eq!(laners(&history(), "puuid-caps"), None, "no enemy played mid");
    }

    /// A ranked game of 6:40 the player `puuid-jungler` lost on Viego, against Lee Sin.
    fn unseen_game() -> Value {
        json!({
            "gameId": 1_648_731_454_u64, "gameCreation": 1_000_000, "gameDuration": 400, "queueId": 420,
            "mapId": 11, "gameMode": "CLASSIC", "gameType": "MATCHED_GAME", "gameVersion": "16.24.846.9498",
            "participants": [
                participant(1, 100, 234, "JUNGLE", "NONE"),
                participant(2, 100, 62, "TOP", "SOLO"),
                participant(6, 200, 64, "JUNGLE", "NONE"),
                participant(7, 200, 103, "MIDDLE", "SOLO"),
            ],
            "participantIdentities": [
                identity(1, "puuid-jungler", "Jungler"),
                identity(2, "puuid-top", "Top"),
                identity(6, "puuid-lee", "Lee"),
                identity(7, "puuid-ahri", "Ahri"),
            ]
        })
    }

    fn unseen_minutes() -> Value {
        let stood = |id: u32, level: u8, gold: i32, cs: [u32; 2]| {
            json!({ "participantId": id, "totalGold": 0, "currentGold": gold, "level": level,
                "minionsKilled": cs[0], "jungleMinionsKilled": cs[1] })
        };
        let kill = |at: u64, killer: u32, victim: u32, assists: &[u32]| {
            json!({ "type": "CHAMPION_KILL", "timestamp": at, "killerId": killer, "victimId": victim,
                "assistingParticipantIds": assists })
        };
        let frame = |at: u64, mine: Value, lee: Value, events: Vec<Value>| json!({ "timestamp": at, "participantFrames": { "1": mine, "6": lee }, "events": events });
        json!({ "frames": [
            frame(0, stood(1, 1, 500, [0, 0]), stood(6, 1, 500, [0, 0]), vec![]),
            frame(60_005, stood(1, 1, 0, [0, 0]), stood(6, 1, 0, [0, 0]), vec![]),
            frame(120_011, stood(1, 2, 90, [0, 8]), stood(6, 3, 120, [0, 12]), vec![kill(100_000, 6, 2, &[])]),
            frame(180_020, stood(1, 3, 310, [2, 16]), stood(6, 4, 40, [0, 20]), vec![kill(150_500, 6, 1, &[7])]),
            frame(400_000, stood(1, 6, 800, [5, 40]), stood(6, 7, 900, [0, 50]), vec![kill(390_000, 0, 1, &[])]),
        ] })
    }

    #[test]
    fn reads_a_game_that_was_not_followed_from_the_players_side() {
        let game = unseen(&unseen_game(), Some(&unseen_minutes()), "puuid-jungler").unwrap();
        assert_eq!(
            (game.game_id, game.ended_at, game.seconds, game.mode, game.patch.as_deref()),
            (1_648_731_454, 1_400_000, 400, GameMode::Rift, Some("16.24")),
        );
        assert_eq!(
            (game.champion, game.role, game.opponent, game.won),
            (ChampionId(234), Some(Role::Jungle), Some(ChampionId(64)), false),
        );
        assert_eq!(game.cs, [0, 8, 18], "by the end of each minute; the last frame is the game's end");
        assert_eq!(
            game.deaths,
            [
                UnseenDeath {
                    at: 150,
                    killer: Some(ChampionId(64)),
                    killer_level: Some(3),
                    level: 2,
                    by: vec![ChampionId(64), ChampionId(103)],
                    unspent_gold: 90,
                    killer_score: Some((2, 0)),
                },
                UnseenDeath {
                    at: 390,
                    killer: None,
                    killer_level: None,
                    level: 3,
                    by: vec![],
                    unspent_gold: 310,
                    killer_score: None,
                },
            ],
        );
    }

    #[test]
    fn an_unseen_game_without_its_minutes_keeps_what_the_game_tells() {
        let game = unseen(&unseen_game(), None, "puuid-jungler").unwrap();
        assert_eq!((game.champion, game.seconds, game.cs.len(), game.deaths.len()), (ChampionId(234), 400, 0, 0));
    }

    #[test]
    fn a_remake_a_custom_game_and_a_game_of_someone_else_are_not_read_as_unseen() {
        let with = |key: &str, value: Value| {
            let mut game = unseen_game();
            game[key] = value;
            game
        };
        assert!(unseen(&with("gameDuration", json!(200)), None, "puuid-jungler").is_none(), "a remake");
        assert!(unseen(&with("gameType", json!("CUSTOM_GAME")), None, "puuid-jungler").is_none());
        assert!(unseen(&unseen_game(), None, "puuid-nobody").is_none());
        assert!(unseen(&unseen_game(), None, "").is_none());
    }

    #[test]
    fn lists_each_game_with_when_it_ended() {
        let list = json!({ "games": { "games": [
            { "gameId": 7, "gameCreation": 1_000_000, "gameDuration": 400 },
            { "gameId": 8 },
        ] } });
        assert_eq!(listed_ends(&list), [(7, 1_400_000)]);
    }

    #[test]
    fn reads_the_gold_between_the_teams_each_minute() {
        let frame = |at: u64, gold: [i32; 2]| {
            json!({ "timestamp": at, "participantFrames": {
                "1": { "participantId": 1, "totalGold": gold[0] },
                "6": { "participantId": 6, "totalGold": gold[1] }
            } })
        };
        let game = json!({
            "participants": [participant(1, 100, 412, "BOTTOM", "DUO_SUPPORT"), participant(6, 200, 222, "BOTTOM", "DUO_CARRY")],
            "participantIdentities": [identity(1, "puuid-support", "Support"), identity(6, "puuid-rekkles", "Rekkles")]
        });
        let minutes =
            json!({ "frames": [frame(0, [500, 500]), frame(60_000, [700, 640]), frame(95_000, [900, 1_300])] });
        assert_eq!(gold_lead(&game, &minutes, |puuid, _| puuid == "puuid-support"), Some(vec![60, -400]));
        assert_eq!(gold_lead(&game, &minutes, |_, champion| champion == ChampionId(222)), Some(vec![-60, 400]));
        assert_eq!(gold_lead(&game, &minutes, |_, _| false), None, "the player is not in it");
        assert_eq!(gold_lead(&game, &json!({ "frames": [frame(0, [500, 500])] }), |_, _| true), None);
        assert_eq!(gold_lead(&game, &json!({}), |_, _| true), None);
    }

    #[test]
    fn reads_a_games_kills_and_objectives_from_its_minutes() {
        let game = json!({
            "participants": [participant(1, 100, 412, "BOTTOM", "DUO_SUPPORT"), participant(6, 200, 222, "BOTTOM", "DUO_CARRY")],
            "participantIdentities": [identity(1, "puuid-support", "Support"), identity(6, "puuid-rekkles", "Rekkles")]
        });
        let kill = |at: u64, killer: u32, victim: u32| {
            json!({ "type": "CHAMPION_KILL", "timestamp": at, "killerId": killer, "victimId": victim,
                "assistingParticipantIds": [], "position": { "x": 10, "y": 20 } })
        };
        let minutes = json!({ "frames": [
            { "timestamp": 0, "events": [{ "type": "ITEM_PURCHASED", "timestamp": 5, "participantId": 1 }] },
            { "timestamp": 60_000, "events": [
                kill(30_000, 1, 6), kill(36_000, 1, 6), kill(50_000, 0, 1),
                { "type": "CHAMPION_KILL", "timestamp": 55_000, "killerId": 6, "victimId": 1, "assistingParticipantIds": [] },
                { "type": "BUILDING_KILL", "timestamp": 58_000, "teamId": 200, "buildingType": "TOWER_BUILDING" },
                { "type": "BUILDING_KILL", "timestamp": 59_000, "teamId": 100, "buildingType": "INHIBITOR_BUILDING" },
                { "type": "ELITE_MONSTER_KILL", "timestamp": 59_500, "killerId": 6, "monsterType": "DRAGON", "monsterSubType": "FIRE_DRAGON" },
                { "type": "ELITE_MONSTER_KILL", "timestamp": 59_600, "killerId": 1, "monsterType": "HORDE" },
                { "type": "ELITE_MONSTER_KILL", "timestamp": 59_650, "killerId": 1, "monsterType": "HORDE" },
                { "type": "ELITE_MONSTER_KILL", "timestamp": 59_700, "killerId": 0, "monsterType": "BARON_NASHOR" },
                { "type": "ELITE_MONSTER_KILL", "timestamp": 59_800, "killerId": 1, "monsterType": "SOMETHING_NEW" }
            ] }
        ] });
        let slug = |id: ChampionId| (id == ChampionId(222)).then(|| "Jinx".to_owned());
        let told = told(&game, &minutes, |puuid, _| puuid == "puuid-support", slug).unwrap();
        assert_eq!(told.gold_lead, None, "minutes that count no gold");
        assert_eq!(
            told.cast,
            [Cast { id: 6, champion: "Jinx".into(), ours: false, me: false }],
            "a champion with a name"
        );
        assert_eq!(
            told.team_kills,
            [
                TeamKill { at: 30_000, ours: true, mine: true, who: vec![6, 1], spot: Some([10, 20]) },
                TeamKill { at: 36_000, ours: true, mine: true, who: vec![6, 1], spot: Some([10, 20]) },
                TeamKill { at: 50_000, ours: false, mine: true, who: vec![1], spot: Some([10, 20]) },
                TeamKill { at: 55_000, ours: false, mine: true, who: vec![1, 6], spot: None },
            ]
        );
        let taken = |at, objective, ours| Moment::Objective { at, objective, ours, stolen: false, count: 1 };
        assert_eq!(
            told.feed,
            [
                Moment::Kill { at: 30, victim: "Jinx".into(), streak: 1, ace: false },
                Moment::Kill { at: 36, victim: "Jinx".into(), streak: 2, ace: false },
                taken(58, Objective::Tower, true),
                taken(59, Objective::Inhibitor, false),
                taken(59, Objective::InfernalDragon, false),
                Moment::Objective { at: 59, objective: Objective::Voidgrub, ours: true, stolen: false, count: 2 },
            ]
        );
        // Every objective names a time, a side and only players of that side.
        assert_eq!(told.taken.len(), 5, "{:?}", told.taken);
        assert_eq!(told.taken.iter().map(|t| t.ours).collect::<Vec<_>>(), [true, false, false, true, true]);
        assert!(told.taken.iter().all(|t| t.who.iter().all(|&id| (id <= 5) == t.ours)), "{:?}", told.taken);
        assert!(super::told(&game, &minutes, |_, _| false, slug).is_none(), "the player is not in it");
    }

    #[tokio::test]
    async fn asks_the_client_for_one_game_and_takes_no_answer_as_none() {
        let server = MockServer::start().await;
        Mock::given(path("/lol-match-history/v1/games/7200000014"))
            .respond_with(ResponseTemplate::new(200).set_body_json(history()))
            .mount(&server)
            .await;
        Mock::given(path("/lol-match-history/v1/games/1"))
            .respond_with(ResponseTemplate::new(404).set_body_json(json!({ "errorCode": "RPC_ERROR" })))
            .mount(&server)
            .await;
        let rest = Rest::new(server.uri(), "Basic x".into()).unwrap();

        assert_eq!(game(&rest, 7_200_000_014).await.unwrap(), Some(history()));
        assert_eq!(game(&rest, 1).await.unwrap(), None);
        let gone = Rest::new("http://127.0.0.1:9".into(), "Basic x".into()).unwrap();
        assert!(game(&gone, 1).await.is_err(), "no client");
    }
}
