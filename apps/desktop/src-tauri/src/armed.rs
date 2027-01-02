//! What the player armed by a click: accepting the matches of the search they are in, for as long
//! as it lasts, and locking in a ban or a pick in the champion select they are in, each once. Every
//! one starts off, goes off once it can no longer be used, and none is kept between runs.

use std::sync::{Mutex, PoisonError};

use crit_types::ChampionId;
use lcu::champ_select::{Action, ChampSelect, Phase as DraftPhase, Turn};
use lcu::lobby::Phase;
use serde::Serialize;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub struct Armed {
    /// Accept every match this search finds, until it ends.
    pub accept: bool,
    /// The champion to ban when the player's ban comes up.
    pub ban: Option<ChampionId>,
    /// The champion to lock in when the player's pick comes up.
    pub pick: Option<ChampionId>,
    /// The champion last shown in the client from Crit as the player's ban, this champion select.
    pub shown_ban: Option<ChampionId>,
    /// The same for their pick.
    pub shown_pick: Option<ChampionId>,
    /// The ban the player chose from Crit, still to show in the client once their ban is on the
    /// clock: the client keeps none chosen while players plan.
    #[serde(skip)]
    pub owed_ban: Option<ChampionId>,
}

/// What an armed accept does at a look at the queue.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Accept {
    /// Still searching, or the match is answered and the other players have yet to.
    Wait,
    /// A match waits for the player's answer.
    Now,
    /// The search is over: stopped, left, or in its game.
    Off,
}

impl Armed {
    /// What an armed accept does while the queue stands at `phase`, `None` for a closed client.
    /// `fresh` is just after it was armed, when the client may not have said yet that it searches.
    #[must_use]
    pub const fn on_queue(phase: Option<Phase>, fresh: bool) -> Accept {
        match phase {
            Some(Phase::ReadyCheck) => Accept::Now,
            Some(Phase::Searching | Phase::Accepted) => Accept::Wait,
            Some(Phase::Idle | Phase::Lobby) | None if fresh => Accept::Wait,
            _ => Accept::Off,
        }
    }

    /// Arms `champion` as the ban or pick, or takes it off with `None`.
    pub const fn arm(&mut self, kind: Action, champion: Option<ChampionId>) {
        match kind {
            Action::Ban => self.ban = champion,
            Action::Pick => self.pick = champion,
        }
    }

    /// Notes the champion Crit just showed in the client as the player's ban or pick.
    pub const fn show(&mut self, kind: Action, champion: ChampionId) {
        match kind {
            Action::Ban => {
                self.shown_ban = Some(champion);
                self.owed_ban = Some(champion);
            }
            Action::Pick => self.shown_pick = Some(champion),
        }
    }

    /// The ban the player chose from Crit before their ban came up, due to be shown in the client
    /// now that it is on the clock and shows none. Handed out once, and dropped once they show or
    /// lock a ban themself.
    pub fn on_ban_turn(&mut self, select: &ChampSelect) -> Option<ChampionId> {
        let champion = self.owed_ban?;
        let me = select.allies.iter().find(|p| p.is_me)?;
        let banning = select.phase == DraftPhase::BanPick && me.acting == Some(Action::Ban);
        let past = select.my_ban.is_some()
            || matches!(select.phase, DraftPhase::Finalization | DraftPhase::GameStarting)
            || (banning && me.banning.is_some());
        if past || banning {
            self.owed_ban = None;
        }
        (banning && !past).then_some(champion)
    }

    /// The locks due at this look at champion select, each taken off as it is handed out. What can
    /// no longer be locked goes off too, and all of it with the champion select itself.
    pub fn on_select(&mut self, select: Option<&ChampSelect>) -> Vec<(Action, ChampionId)> {
        let Some(select) = select else {
            *self = Self { accept: self.accept, ..Self::default() };
            return Vec::new();
        };
        let mut due = Vec::new();
        for (kind, armed) in [(Action::Ban, &mut self.ban), (Action::Pick, &mut self.pick)] {
            let Some(champion) = *armed else { continue };
            match select.turn(kind, champion) {
                Turn::Waiting => {}
                Turn::Now => {
                    *armed = None;
                    due.push((kind, champion));
                }
                Turn::Gone => *armed = None,
            }
        }
        // A ban being locked needs no showing first.
        if due.iter().any(|(kind, _)| *kind == Action::Ban) {
            self.owed_ban = None;
        }
        due
    }
}

/// What is armed now, for the app's life.
#[derive(Debug, Default)]
pub struct Arms(Mutex<Armed>);

impl Arms {
    pub fn now(&self) -> Armed {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Changes what is armed. Answers what `change` answered, and the new state when it differs
    /// from the old, to tell the windows.
    pub fn change<T>(&self, change: impl FnOnce(&mut Armed) -> T) -> (T, Option<Armed>) {
        let mut armed = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let before = *armed;
        let answer = change(&mut armed);
        (answer, (*armed != before).then_some(*armed))
    }
}

#[cfg(test)]
mod tests {
    use lcu::champ_select::{Phase as Draft, Pick};

    use super::*;

    fn draft() -> ChampSelect {
        let fixture = format!("{}/../../../crates/lcu/fixtures/champ-select/planning.json", env!("CARGO_MANIFEST_DIR"));
        let mut select =
            lcu::champ_select::parse(&serde_json::from_str(&std::fs::read_to_string(fixture).unwrap()).unwrap())
                .unwrap();
        select.phase = Draft::BanPick;
        for (i, player) in select.allies.iter_mut().enumerate() {
            player.is_me = i == 0;
            player.acting = None;
        }
        select
    }

    #[test]
    fn an_armed_accept_answers_every_match_of_its_search_and_no_other() {
        assert_eq!(Armed::on_queue(Some(Phase::Searching), false), Accept::Wait);
        assert_eq!(Armed::on_queue(Some(Phase::ReadyCheck), false), Accept::Now);
        assert_eq!(Armed::on_queue(Some(Phase::Accepted), false), Accept::Wait, "another player may decline");
        for over in [Phase::Idle, Phase::Lobby, Phase::Playing, Phase::InGame] {
            assert_eq!(Armed::on_queue(Some(over), false), Accept::Off, "{over:?}");
        }
        assert_eq!(Armed::on_queue(None, false), Accept::Off, "the client closed");
    }

    #[test]
    fn a_fresh_accept_waits_for_the_client_to_say_it_searches() {
        for early in [Some(Phase::Idle), Some(Phase::Lobby), None] {
            assert_eq!(Armed::on_queue(early, true), Accept::Wait, "{early:?}");
        }
        assert_eq!(Armed::on_queue(Some(Phase::InGame), true), Accept::Off);
    }

    #[test]
    fn a_ban_and_a_pick_are_each_locked_once_on_their_turn() {
        let (yasuo, ahri) = (ChampionId(157), ChampionId(103));
        let mut armed = Armed::default();
        armed.arm(Action::Ban, Some(yasuo));
        armed.arm(Action::Pick, Some(ahri));

        let mut select = draft();
        assert_eq!(armed.on_select(Some(&select)), [], "neither turn has come");
        assert_eq!((armed.ban, armed.pick), (Some(yasuo), Some(ahri)));

        select.allies[0].acting = Some(Action::Ban);
        assert_eq!(armed.on_select(Some(&select)), [(Action::Ban, yasuo)]);
        assert_eq!(armed.on_select(Some(&select)), [], "once");
        assert_eq!((armed.ban, armed.pick), (None, Some(ahri)));

        select.allies[0].acting = Some(Action::Pick);
        assert_eq!(armed.on_select(Some(&select)), [(Action::Pick, ahri)]);
        assert_eq!(armed, Armed::default());
    }

    #[test]
    fn what_can_no_longer_be_locked_goes_off_without_a_lock() {
        let ahri = ChampionId(103);
        let mut armed = Armed::default();
        armed.arm(Action::Pick, Some(ahri));
        let mut select = draft();
        select.enemies[0].champion = Some(ahri);
        select.enemies[0].pick = Pick::Locked;
        select.allies[0].acting = Some(Action::Pick);
        assert_eq!(armed.on_select(Some(&select)), []);
        assert_eq!(armed.pick, None);

        armed.arm(Action::Pick, Some(ahri));
        armed.arm(Action::Pick, None);
        assert_eq!(armed.pick, None, "taken off by the player");
    }

    #[test]
    fn the_end_of_champion_select_takes_everything_of_it_off_and_leaves_the_accept() {
        let mut armed = Armed { accept: true, ..Armed::default() };
        armed.arm(Action::Ban, Some(ChampionId(157)));
        armed.show(Action::Ban, ChampionId(157));
        armed.show(Action::Pick, ChampionId(103));
        assert_eq!((armed.shown_ban, armed.shown_pick), (Some(ChampionId(157)), Some(ChampionId(103))));

        assert_eq!(armed.on_select(None), []);
        assert_eq!(armed, Armed { accept: true, ..Armed::default() });
    }

    #[test]
    fn a_ban_chosen_while_planning_is_shown_once_when_the_ban_comes_up() {
        let yasuo = ChampionId(157);
        let mut armed = Armed::default();
        let mut select = draft();
        assert_eq!(armed.on_ban_turn(&select), None, "nothing chosen");

        armed.show(Action::Ban, yasuo);
        select.phase = Draft::Planning;
        select.allies[0].acting = Some(Action::Ban);
        assert_eq!(armed.on_ban_turn(&select), None, "the client marks bans in progress while players plan");

        select.phase = Draft::BanPick;
        assert_eq!(armed.on_ban_turn(&select), Some(yasuo));
        assert_eq!(armed.on_ban_turn(&select), None, "once");
        assert_eq!(armed.shown_ban, Some(yasuo));
    }

    #[test]
    fn a_ban_locked_for_the_player_is_not_shown_first() {
        let yasuo = ChampionId(157);
        let mut armed = Armed::default();
        armed.show(Action::Ban, yasuo);
        armed.arm(Action::Ban, Some(yasuo));
        let mut select = draft();
        select.allies[0].acting = Some(Action::Ban);
        assert_eq!(armed.on_select(Some(&select)), [(Action::Ban, yasuo)]);
        assert_eq!(armed.on_ban_turn(&select), None);
    }

    #[test]
    fn a_ban_the_player_shows_or_locked_themself_is_left_alone() {
        let (yasuo, zed) = (ChampionId(157), ChampionId(238));
        let mut select = draft();
        select.allies[0].acting = Some(Action::Ban);

        let mut armed = Armed::default();
        armed.show(Action::Ban, yasuo);
        select.allies[0].banning = Some(zed);
        assert_eq!(armed.on_ban_turn(&select), None);
        select.allies[0].banning = None;
        assert_eq!(armed.on_ban_turn(&select), None, "dropped for good");

        armed.show(Action::Ban, yasuo);
        select.allies[0].acting = None;
        select.my_ban = Some(zed);
        assert_eq!(armed.on_ban_turn(&select), None);
        assert_eq!(armed.owed_ban, None);
    }

    #[test]
    fn a_change_is_told_only_when_something_changed() {
        let arms = Arms::default();
        assert_eq!(arms.change(|armed| armed.accept = false), ((), None));
        let ((), told) = arms.change(|armed| armed.accept = true);
        assert_eq!(told, Some(Armed { accept: true, ..Armed::default() }));
        assert!(arms.now().accept);
    }
}
