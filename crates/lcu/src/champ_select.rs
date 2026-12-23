//! Champion select as `/lol-champ-select/v1/session` describes it: both teams, what each player has
//! locked, hovered or planned, the bans, and who is acting now.
//!
//! It shows only what the client itself shows the player. Enemy hovers arrive as champion 0, and
//! names hidden in ranked arrive empty; neither is read here.

use crit_types::{ChampionId, GameMode, Role};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;

use crate::import::{Error, Rest};

pub const SESSION_URI: &str = "/lol-champ-select/v1/session";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Phase {
    /// Players show the champion they intend to play.
    Planning,
    BanPick,
    /// Picks are in; players swap and choose runes and skins.
    Finalization,
    GameStarting,
    #[serde(other)]
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Pick {
    None,
    /// Shown during planning; teammates only.
    Intent,
    /// Selected but not locked; teammates only.
    Hovering,
    Locked,
}

/// What a player is doing on the clock.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Ban,
    Pick,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Player {
    pub cell_id: i64,
    pub position: Option<Role>,
    pub champion: Option<ChampionId>,
    pub pick: Pick,
    /// The local player.
    pub is_me: bool,
    /// The ban or pick in progress, if any. In ranked every player bans at once.
    pub acting: Option<Action>,
    /// The champion this player is hovering to ban, before the ban locks. Teammates only: the
    /// client shows enemy hovers as no champion.
    pub banning: Option<ChampionId>,
    /// Teammates only; `None` while the client reports none.
    pub summoner_spells: Option<[u32; 2]>,
    /// The skin a teammate has chosen for their champion, by Data Dragon skin number. Teammates
    /// only: the client shows every enemy in their default skin until the game loads.
    pub skin: Option<u16>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ChampSelect {
    pub phase: Phase,
    pub queue_id: i64,
    /// The kind of game being drafted. A custom game has no queue to tell it by: until the
    /// client's own word for the map is asked (`mode_unsure`), a bench says ARAM and anything
    /// else Summoner's Rift.
    pub mode: GameMode,
    /// Whether `mode` is a guess, to be settled by asking the client which map the game is on.
    #[serde(skip)]
    pub mode_unsure: bool,
    /// The champions on the bench, free for anyone on the team to take, as in ARAM.
    pub bench: Vec<ChampionId>,
    pub allies: Vec<Player>,
    pub enemies: Vec<Player>,
    pub ally_bans: Vec<ChampionId>,
    pub enemy_bans: Vec<ChampionId>,
    /// The champion the local player banned, once their ban is locked.
    pub my_ban: Option<ChampionId>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawSession {
    local_player_cell_id: i64,
    timer: RawTimer,
    #[serde(default)]
    queue_id: i64,
    #[serde(default, deserialize_with = "or_default")]
    bench_enabled: bool,
    #[serde(default, deserialize_with = "or_default")]
    bench_champions: Vec<RawBenched>,
    my_team: Vec<RawMember>,
    their_team: Vec<RawMember>,
    actions: Vec<Vec<RawAction>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawBenched {
    #[serde(default, deserialize_with = "or_default")]
    champion_id: u32,
}

#[derive(Deserialize)]
struct RawTimer {
    phase: Phase,
}

// The client sends `null` for some of these in some queues and client versions. One unreadable
// field must not drop the whole update, or the panel stops following champion select.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawMember {
    cell_id: i64,
    #[serde(default, deserialize_with = "or_default")]
    assigned_position: String,
    #[serde(default, deserialize_with = "or_default")]
    champion_id: u32,
    #[serde(default, deserialize_with = "or_default")]
    champion_pick_intent: u32,
    #[serde(default, deserialize_with = "or_default")]
    spell1_id: u32,
    #[serde(default, deserialize_with = "or_default")]
    spell2_id: u32,
    /// The champion's id times 1000 plus the skin number, as in `103015`.
    #[serde(default, deserialize_with = "or_default")]
    selected_skin_id: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawAction {
    #[serde(default, deserialize_with = "or_default")]
    id: i64,
    actor_cell_id: i64,
    #[serde(default, deserialize_with = "champion_or_none")]
    champion_id: u32,
    #[serde(default, deserialize_with = "or_default")]
    completed: bool,
    #[serde(default, deserialize_with = "or_default")]
    is_in_progress: bool,
    #[serde(default, deserialize_with = "or_default")]
    is_ally_action: bool,
    #[serde(rename = "type", default, deserialize_with = "or_default")]
    kind: String,
}

/// Reads `null` as the type's default.
fn or_default<'de, D: Deserializer<'de>, T: Deserialize<'de> + Default>(d: D) -> Result<T, D::Error> {
    Ok(Option::<T>::deserialize(d)?.unwrap_or_default())
}

/// Reads a champion id, with `null` and the `-1` of a skipped ban as no champion.
fn champion_or_none<'de, D: Deserializer<'de>>(d: D) -> Result<u32, D::Error> {
    Ok(Option::<i64>::deserialize(d)?.and_then(|id| u32::try_from(id).ok()).unwrap_or_default())
}

/// Reads a champion select session payload.
///
/// # Errors
/// When the payload lacks the fields every session carries.
pub fn parse(session: &Value) -> Result<ChampSelect, serde_json::Error> {
    let raw = RawSession::deserialize(session)?;
    let actions: Vec<&RawAction> = raw.actions.iter().flatten().collect();

    let bans = |ally: bool| {
        actions
            .iter()
            .filter(|a| a.kind == "ban" && a.completed && a.is_ally_action == ally)
            .filter_map(|a| champion(a.champion_id))
            .collect()
    };
    let players = |members: &[RawMember], allies: bool| {
        members.iter().map(|m| player(m, &actions, raw.local_player_cell_id, allies)).collect()
    };

    Ok(ChampSelect {
        phase: raw.timer.phase,
        queue_id: raw.queue_id,
        mode: GameMode::of_queue(raw.queue_id).unwrap_or(if raw.bench_enabled {
            GameMode::Aram
        } else {
            GameMode::Rift
        }),
        mode_unsure: GameMode::of_queue(raw.queue_id).is_none() && !raw.bench_enabled,
        bench: raw.bench_champions.iter().filter_map(|b| champion(b.champion_id)).collect(),
        allies: players(&raw.my_team, true),
        enemies: players(&raw.their_team, false),
        ally_bans: bans(true),
        enemy_bans: bans(false),
        my_ban: actions
            .iter()
            .find(|a| a.kind == "ban" && a.completed && a.is_ally_action && a.actor_cell_id == raw.local_player_cell_id)
            .and_then(|a| champion(a.champion_id)),
    })
}

/// Shows `champion` as the local player's ban or pick, as clicking it in the client does: hovered,
/// never locked in. Their action on the clock if it is of that kind, else their next one, which is
/// how a pick is planned before its turn. `false` when they have no such action left.
///
/// Riot allows this only on the player's request, so callers run it from a click.
///
/// # Errors
/// When the client cannot be reached, is not in champion select, or refuses the champion.
pub async fn hover(rest: &Rest, kind: Action, champion: ChampionId) -> Result<bool, Error> {
    let Some(action) = own_action(rest, kind, false).await? else { return Ok(false) };
    rest.request(reqwest::Method::PATCH, &format!("{SESSION_URI}/actions/{action}"))
        .json(&serde_json::json!({ "championId": champion.0 }))
        .send()
        .await?
        .error_for_status()?;
    Ok(true)
}

/// Locks `champion` in as the local player's ban or pick, as the client's own lock button does.
/// Only their action of that kind on the clock is locked: `false` when it is not their turn.
///
/// It runs for a champion the player armed by a click, once.
///
/// # Errors
/// When the client cannot be reached, is not in champion select, or refuses the champion.
pub async fn lock(rest: &Rest, kind: Action, champion: ChampionId) -> Result<bool, Error> {
    let Some(action) = own_action(rest, kind, true).await? else { return Ok(false) };
    rest.request(reqwest::Method::PATCH, &format!("{SESSION_URI}/actions/{action}"))
        .json(&serde_json::json!({ "championId": champion.0, "completed": true }))
        .send()
        .await?
        .error_for_status()?;
    Ok(true)
}

/// The id of the local player's ban or pick still to make: the one on the clock, else, unless
/// only that will do, their next.
async fn own_action(rest: &Rest, kind: Action, on_the_clock: bool) -> Result<Option<i64>, Error> {
    let response = rest.request(reqwest::Method::GET, SESSION_URI).send().await?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Err(Error::NotInChampSelect);
    }
    let session: Value = response.error_for_status()?.json().await?;
    let Ok(raw) = RawSession::deserialize(&session) else { return Ok(None) };
    let wanted = match kind {
        Action::Ban => "ban",
        Action::Pick => "pick",
    };
    let mine = || {
        raw.actions
            .iter()
            .flatten()
            .filter(|a| a.actor_cell_id == raw.local_player_cell_id && a.kind == wanted && !a.completed)
    };
    // While players plan, the client already marks every ban as in progress.
    let now = mine().find(|a| a.is_in_progress).filter(|_| !on_the_clock || raw.timer.phase == Phase::BanPick);
    Ok(if on_the_clock { now } else { now.or_else(|| mine().next()) }.map(|a| a.id))
}

/// Where a ban or pick the player armed stands in a champion select.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Turn {
    /// Their ban or pick has not come up yet.
    Waiting,
    /// It is on the clock and the champion is free.
    Now,
    /// The champion is banned, taken or wanted by a teammate, the player shows another, or the
    /// turn is past.
    Gone,
}

impl ChampSelect {
    /// Whether `champion`, armed as the local player's ban or pick, is due, still waits, or is off.
    #[must_use]
    pub fn turn(&self, kind: Action, champion: ChampionId) -> Turn {
        let Some(me) = self.allies.iter().find(|p| p.is_me) else { return Turn::Gone };
        let mut others = self.allies.iter().chain(&self.enemies).filter(|p| !p.is_me);
        let another = |shown: Option<ChampionId>| shown.is_some_and(|shown| shown != champion);
        let gone = matches!(self.phase, Phase::Finalization | Phase::GameStarting)
            || self.ally_bans.iter().chain(&self.enemy_bans).any(|banned| *banned == champion)
            || match kind {
                // A champion a teammate shows is theirs to play, and a locked one cannot be banned.
                Action::Ban => {
                    self.my_ban.is_some() || another(me.banning) || others.any(|p| p.champion == Some(champion))
                }
                Action::Pick => {
                    me.pick == Pick::Locked
                        || another(me.champion)
                        || others.any(|p| p.pick == Pick::Locked && p.champion == Some(champion))
                }
            };
        if gone {
            Turn::Gone
        } else if self.phase == Phase::BanPick && me.acting == Some(kind) {
            // While players plan, the client already marks every ban as in progress.
            Turn::Now
        } else {
            Turn::Waiting
        }
    }
}

fn player(member: &RawMember, actions: &[&RawAction], me: i64, ally: bool) -> Player {
    let own = || actions.iter().filter(|a| a.actor_cell_id == member.cell_id);
    let picks = || own().filter(|a| a.kind == "pick");

    let (pick, champion_id) = if let Some(locked) = picks().find(|a| a.completed) {
        (Pick::Locked, locked.champion_id)
    } else if let Some(hover) = picks().find(|a| a.is_in_progress && a.champion_id != 0) {
        (Pick::Hovering, hover.champion_id)
    } else if member.champion_pick_intent != 0 {
        (Pick::Intent, member.champion_pick_intent)
    } else if member.champion_id != 0 {
        // Picks swapped or locked outside the action list, as in finalization.
        (Pick::Locked, member.champion_id)
    } else {
        (Pick::None, 0)
    };

    Player {
        cell_id: member.cell_id,
        position: position(&member.assigned_position),
        champion: champion(champion_id),
        pick,
        is_me: ally && member.cell_id == me,
        acting: own().filter(|a| a.is_in_progress).find_map(|a| match a.kind.as_str() {
            "ban" => Some(Action::Ban),
            "pick" => Some(Action::Pick),
            _ => None,
        }),
        banning: own().find(|a| a.kind == "ban" && a.is_in_progress).and_then(|a| champion(a.champion_id)),
        summoner_spells: (ally && member.spell1_id != 0).then_some([member.spell1_id, member.spell2_id]),
        skin: skin(member.selected_skin_id, champion_id).filter(|_| ally),
    }
}

/// The skin number of a skin id, when the skin is of `champion`.
fn skin(skin_id: u32, champion: u32) -> Option<u16> {
    (champion != 0 && skin_id / 1000 == champion).then(|| u16::try_from(skin_id % 1000).ok()).flatten()
}

fn champion(id: u32) -> Option<ChampionId> {
    (id != 0).then_some(ChampionId(id))
}

fn position(name: &str) -> Option<Role> {
    match name {
        "top" => Some(Role::Top),
        "jungle" => Some(Role::Jungle),
        "middle" => Some(Role::Middle),
        "bottom" => Some(Role::Bottom),
        "utility" => Some(Role::Utility),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Session snapshots from a recorded ranked solo queue game, trimmed to the fields read here.
    fn fixture(name: &str) -> Value {
        let path = format!("{}/fixtures/champ-select/{name}.json", env!("CARGO_MANIFEST_DIR"));
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
    }

    fn champions(players: &[Player]) -> Vec<(Pick, Option<u32>)> {
        players.iter().map(|p| (p.pick, p.champion.map(|c| c.0))).collect()
    }

    #[test]
    fn planning_starts_empty_with_positions_and_me() {
        let select = parse(&fixture("planning")).unwrap();

        assert_eq!(select.phase, Phase::Planning);
        assert_eq!(select.queue_id, 420);
        assert_eq!((select.allies.len(), select.enemies.len()), (5, 5));
        assert!(champions(&select.allies).iter().chain(&champions(&select.enemies)).all(|c| *c == (Pick::None, None)));
        assert!(select.ally_bans.is_empty() && select.enemy_bans.is_empty());
        assert_eq!(select.allies.iter().filter(|p| p.is_me).count(), 1);
        assert!(select.allies.iter().all(|p| p.position.is_some()));
        assert!(select.enemies.iter().all(|p| p.summoner_spells.is_none() && !p.is_me && p.position.is_none()));
    }

    #[test]
    fn mid_draft_has_bans_an_enemy_lock_and_two_teammates_on_the_clock() {
        let select = parse(&fixture("ban-pick")).unwrap();

        assert_eq!(select.phase, Phase::BanPick);
        assert_eq!((select.ally_bans.len(), select.enemy_bans.len()), (5, 5));
        assert_eq!(select.enemies[0].pick, Pick::Locked);
        assert_eq!(select.enemies[0].champion, Some(ChampionId(84)));

        let acting: Vec<_> =
            select.allies.iter().filter_map(|p| Some((p.cell_id, p.acting?, p.pick, p.champion))).collect();
        assert_eq!(
            acting,
            [(5, Action::Pick, Pick::None, None), (6, Action::Pick, Pick::Hovering, Some(ChampionId(99)))]
        );
        assert!(select.enemies.iter().all(|p| p.acting.is_none()));
    }

    #[test]
    fn an_intent_shows_until_the_teammate_hovers() {
        let mut session = fixture("ban-pick");
        session["myTeam"][2]["championPickIntent"] = 103.into();

        let select = parse(&session).unwrap();
        assert_eq!((select.allies[2].pick, select.allies[2].champion), (Pick::Intent, Some(ChampionId(103))));
    }

    #[test]
    fn finalization_has_every_champion_locked() {
        let select = parse(&fixture("finalization")).unwrap();

        assert_eq!(select.phase, Phase::Finalization);
        for team in [&select.allies, &select.enemies] {
            assert_eq!(team.len(), 5);
            assert!(champions(team).iter().all(|(pick, id)| *pick == Pick::Locked && id.is_some()));
        }
        assert!(select.allies.iter().all(|p| p.summoner_spells.is_some_and(|s| s[0] != 0)));
        assert!(select.allies.iter().chain(&select.enemies).all(|p| p.acting.is_none()));
    }

    #[test]
    fn teammates_show_their_chosen_skins_and_enemies_none() {
        let select = parse(&fixture("skins")).unwrap();

        let allies: Vec<_> = select.allies.iter().map(|p| (p.champion.map(|c| c.0), p.skin)).collect();
        assert_eq!(
            allies,
            [
                (Some(234), Some(18)),
                (Some(103), Some(0)),
                (Some(89), Some(0)),
                (Some(21), Some(18)),
                (Some(85), Some(4))
            ]
        );
        assert!(select.enemies.iter().all(|p| p.skin.is_none()), "the client hides enemy skins");
    }

    #[test]
    fn a_skin_of_another_champion_is_no_skin() {
        let mut session = fixture("skins");
        session["myTeam"][0]["selectedSkinId"] = 103_015.into();
        session["myTeam"][1]["selectedSkinId"] = 0.into();

        let select = parse(&session).unwrap();
        assert_eq!((select.allies[0].skin, select.allies[1].skin), (None, None));
        assert!(parse(&fixture("ban-pick")).unwrap().allies.iter().all(|p| p.skin.is_none()));
    }

    #[test]
    fn unknown_phases_and_positions_do_not_fail() {
        let mut session = fixture("planning");
        session["timer"]["phase"] = "SOMETHING_NEW".into();
        session["myTeam"][0]["assignedPosition"] = "".into();

        let select = parse(&session).unwrap();
        assert_eq!(select.phase, Phase::Unknown);
        assert_eq!(select.allies[0].position, None);
    }

    /// In ranked all ten players ban at once; a teammate's hovered ban shows before it locks.
    #[test]
    fn everyone_bans_at_once_and_a_hovered_ban_shows() {
        let mut session = fixture("planning");
        let ban = |cell: i64, champion: u32, ally: bool| {
            serde_json::json!({
                "actorCellId": cell, "championId": champion, "completed": false,
                "isInProgress": true, "isAllyAction": ally, "type": "ban",
            })
        };
        let cells = |team: &str| -> Vec<i64> {
            session[team].as_array().unwrap().iter().map(|m| m["cellId"].as_i64().unwrap()).collect()
        };
        let (mine, theirs) = (cells("myTeam"), cells("theirTeam"));
        let mut bans: Vec<_> = mine.iter().map(|&c| ban(c, 0, true)).collect();
        bans[0]["championId"] = 157.into();
        bans.extend(theirs.iter().map(|&c| ban(c, 0, false)));
        session["actions"] = serde_json::json!([bans]);
        session["timer"]["phase"] = "BAN_PICK".into();

        let select = parse(&session).unwrap();
        assert!(select.allies.iter().chain(&select.enemies).all(|p| p.acting == Some(Action::Ban)));
        assert_eq!(select.allies[0].banning, Some(ChampionId(157)));
        assert!(select.allies[1..].iter().all(|p| p.banning.is_none()));
        assert!(select.ally_bans.is_empty(), "a hovered ban is not a ban yet");
    }

    #[test]
    fn null_fields_read_as_empty_rather_than_dropping_the_update() {
        let mut session = fixture("ban-pick");
        session["myTeam"][1]["assignedPosition"] = serde_json::Value::Null;
        session["myTeam"][1]["championPickIntent"] = serde_json::Value::Null;
        session["actions"][0][0]["championId"] = serde_json::Value::Null;

        let select = parse(&session).unwrap();
        assert_eq!(select.allies[1].position, None);
    }

    /// A player who lets the ban timer run out bans champion -1.
    #[test]
    fn a_skipped_ban_is_no_ban_and_keeps_the_session() {
        let mut session = fixture("ban-pick");
        session["actions"][0][0]["championId"] = (-1).into();

        let select = parse(&session).unwrap();
        assert_eq!((select.ally_bans.len(), select.enemy_bans.len()), (5, 4));
    }

    #[test]
    fn rejects_a_payload_that_is_not_a_session() {
        assert!(parse(&serde_json::json!({ "errorCode": "RPC_ERROR" })).is_err());
    }

    #[test]
    fn the_players_own_ban_is_named_once_it_locks() {
        let mut session = fixture("planning");
        let me = session["localPlayerCellId"].clone();
        let ban = |completed: bool| {
            serde_json::json!([[{ "id": 7, "actorCellId": me, "championId": 238, "completed": completed,
                "isInProgress": !completed, "isAllyAction": true, "type": "ban" }]])
        };
        session["actions"] = ban(false);
        assert_eq!(parse(&session).unwrap().my_ban, None, "hovered");
        session["actions"] = ban(true);
        assert_eq!(parse(&session).unwrap().my_ban, Some(ChampionId(238)));
    }

    #[tokio::test]
    async fn hovering_sets_the_champion_on_the_players_own_action_and_never_locks_it() {
        use wiremock::matchers::{body_json, method, path};
        use wiremock::{Mock, MockServer, ResponseTemplate};

        let server = MockServer::start().await;
        let rest = Rest::new(server.uri(), "Basic x".into()).unwrap();
        assert!(matches!(hover(&rest, Action::Ban, ChampionId(238)).await, Err(Error::NotInChampSelect)));

        let mut session = fixture("planning");
        let me = session["localPlayerCellId"].clone();
        let action = |id: u32, kind: &str, completed: bool, in_progress: bool| {
            serde_json::json!({ "id": id, "actorCellId": me, "championId": 0, "completed": completed,
                "isInProgress": in_progress, "isAllyAction": true, "type": kind })
        };
        session["actions"] = serde_json::json!([
            [action(3, "ban", true, false), { "id": 4, "actorCellId": -9, "type": "pick" }],
            [action(11, "pick", false, false)]
        ]);
        Mock::given(method("GET"))
            .and(path(SESSION_URI))
            .respond_with(ResponseTemplate::new(200).set_body_json(session))
            .mount(&server)
            .await;
        Mock::given(method("PATCH"))
            .and(path(format!("{SESSION_URI}/actions/11")))
            .and(body_json(serde_json::json!({ "championId": 103 })))
            .respond_with(ResponseTemplate::new(204))
            .expect(1)
            .mount(&server)
            .await;

        assert!(hover(&rest, Action::Pick, ChampionId(103)).await.unwrap(), "planned before its turn");
        assert!(!hover(&rest, Action::Ban, ChampionId(238)).await.unwrap(), "their ban is locked");
        assert!(!lock(&rest, Action::Pick, ChampionId(103)).await.unwrap(), "a pick is locked only on its turn");
    }

    #[tokio::test]
    async fn locking_completes_the_players_own_action_on_the_clock() {
        use wiremock::matchers::{body_json, method, path};
        use wiremock::{Mock, MockServer, ResponseTemplate};

        let server = MockServer::start().await;
        let rest = Rest::new(server.uri(), "Basic x".into()).unwrap();
        assert!(matches!(lock(&rest, Action::Ban, ChampionId(238)).await, Err(Error::NotInChampSelect)));

        let mut session = fixture("planning");
        session["timer"]["phase"] = "BAN_PICK".into();
        let me = session["localPlayerCellId"].clone();
        session["actions"] = serde_json::json!([
            [{ "id": 4, "actorCellId": -9, "isInProgress": true, "type": "ban" },
             { "id": 5, "actorCellId": me, "championId": 0, "completed": false, "isInProgress": true,
               "isAllyAction": true, "type": "ban" }],
            [{ "id": 11, "actorCellId": me, "championId": 0, "completed": false, "isInProgress": false,
               "isAllyAction": true, "type": "pick" }]
        ]);
        Mock::given(method("GET"))
            .and(path(SESSION_URI))
            .respond_with(ResponseTemplate::new(200).set_body_json(session))
            .mount(&server)
            .await;
        Mock::given(method("PATCH"))
            .and(path(format!("{SESSION_URI}/actions/5")))
            .and(body_json(serde_json::json!({ "championId": 238, "completed": true })))
            .respond_with(ResponseTemplate::new(204))
            .expect(1)
            .mount(&server)
            .await;

        assert!(lock(&rest, Action::Ban, ChampionId(238)).await.unwrap());
        assert!(!lock(&rest, Action::Pick, ChampionId(103)).await.unwrap(), "their pick has not come up");

        // The planning phase as recorded: every ban marked in progress before bans are made.
        let planning = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path(SESSION_URI))
            .respond_with(ResponseTemplate::new(200).set_body_json(fixture("planning")))
            .mount(&planning)
            .await;
        let rest = Rest::new(planning.uri(), "Basic x".into()).unwrap();
        assert!(!lock(&rest, Action::Ban, ChampionId(238)).await.unwrap(), "no ban is locked while players plan");
    }

    /// One thing a draft can show.
    type Change = fn(&mut ChampSelect);

    /// A draft with the local player in the first seat, for what an armed ban or pick does in it.
    fn draft(change: impl FnOnce(&mut ChampSelect)) -> ChampSelect {
        let mut select = parse(&fixture("planning")).unwrap();
        select.phase = Phase::BanPick;
        for (i, player) in select.allies.iter_mut().enumerate() {
            player.is_me = i == 0;
        }
        for player in select.allies.iter_mut().chain(&mut select.enemies) {
            player.acting = None;
        }
        change(&mut select);
        select
    }

    #[test]
    fn an_armed_ban_waits_for_its_turn_then_is_due() {
        let yasuo = ChampionId(157);
        assert_eq!(draft(|_| {}).turn(Action::Ban, yasuo), Turn::Waiting);
        assert_eq!(draft(|s| s.allies[0].acting = Some(Action::Pick)).turn(Action::Ban, yasuo), Turn::Waiting);

        let on_the_clock = |s: &mut ChampSelect| s.allies[0].acting = Some(Action::Ban);
        assert_eq!(draft(on_the_clock).turn(Action::Ban, yasuo), Turn::Now);
        let planning = parse(&fixture("planning")).unwrap();
        assert_eq!(planning.allies.iter().find(|p| p.is_me).unwrap().acting, Some(Action::Ban));
        assert_eq!(planning.turn(Action::Ban, yasuo), Turn::Waiting, "bans are not made while players plan");
        let shown = draft(|s| {
            on_the_clock(s);
            s.allies[0].banning = Some(yasuo);
        });
        assert_eq!(shown.turn(Action::Ban, yasuo), Turn::Now, "the ban they show is the one armed");
    }

    #[test]
    fn an_armed_ban_is_off_once_it_cannot_or_should_not_be_made() {
        let yasuo = ChampionId(157);
        let off: [(&str, Change); 7] = [
            ("already banned by their team", |s| s.ally_bans.push(ChampionId(157))),
            ("already banned by the enemy", |s| s.enemy_bans.push(ChampionId(157))),
            ("a teammate shows it as their pick", |s| {
                s.allies[1].champion = Some(ChampionId(157));
                s.allies[1].pick = Pick::Intent;
            }),
            ("the player shows another ban", |s| s.allies[0].banning = Some(ChampionId(238))),
            ("the player has banned", |s| s.my_ban = Some(ChampionId(238))),
            ("the draft is past its bans", |s| s.phase = Phase::Finalization),
            ("the player is not in this draft", |s| s.allies[0].is_me = false),
        ];
        for (why, change) in off {
            let select = draft(|s| {
                s.allies[0].acting = Some(Action::Ban);
                change(s);
            });
            assert_eq!(select.turn(Action::Ban, yasuo), Turn::Gone, "{why}");
        }
    }

    #[test]
    fn an_armed_pick_is_due_on_its_turn_unless_the_champion_is_gone() {
        let ahri = ChampionId(103);
        let planned = |s: &mut ChampSelect| {
            s.allies[0].champion = Some(ChampionId(103));
            s.allies[0].pick = Pick::Intent;
        };
        assert_eq!(draft(planned).turn(Action::Pick, ahri), Turn::Waiting);
        let mine = draft(|s| {
            planned(s);
            s.allies[0].acting = Some(Action::Pick);
        });
        assert_eq!(mine.turn(Action::Pick, ahri), Turn::Now);
        // A teammate may show the same champion; only a lock takes it.
        let wanted = draft(|s| {
            s.allies[0].acting = Some(Action::Pick);
            s.allies[1].champion = Some(ChampionId(103));
            s.allies[1].pick = Pick::Hovering;
        });
        assert_eq!(wanted.turn(Action::Pick, ahri), Turn::Now);

        let off: [(&str, Change); 5] = [
            ("banned", |s| s.enemy_bans.push(ChampionId(103))),
            ("locked by an enemy", |s| {
                s.enemies[0].champion = Some(ChampionId(103));
                s.enemies[0].pick = Pick::Locked;
            }),
            ("the player shows another champion", |s| s.allies[0].champion = Some(ChampionId(238))),
            ("the player has locked", |s| s.allies[0].pick = Pick::Locked),
            ("the game is starting", |s| s.phase = Phase::GameStarting),
        ];
        for (why, change) in off {
            let select = draft(|s| {
                s.allies[0].acting = Some(Action::Pick);
                change(s);
            });
            assert_eq!(select.turn(Action::Pick, ahri), Turn::Gone, "{why}");
        }
    }
}
