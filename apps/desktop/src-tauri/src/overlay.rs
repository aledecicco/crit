//! What the in-game overlay shows: the build chosen before the game, checked against the player's
//! levels and items, the player's own numbers, and the lane opponent as the Tab scoreboard shows
//! them. It repeats the build's own plan and adds nothing the game does not show.

use std::collections::BTreeMap;

use crit_types::{Ability, Benchmark, Role, Spread};
use lcu::live::LiveGame;
use lcu::scoreboard::Line;
use serde::Serialize;

use crate::builds::BuildView;
use crate::ddragon::Item;
use crate::history::Death;
use crate::spikes::{Spiked, What};

/// The overlay's widgets, each a window of its own over the game, so the player puts each where
/// they look for it. All hear the same `Overlay` and draw their own lines of it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Widget {
    /// The player's own numbers.
    Pace,
    /// The player's level and CS against the lane opponent's.
    Lane,
    /// A jungler's first clear, until a minute after it ends.
    Jungle,
    /// The skill to level, the next item and the build path.
    Build,
    /// The death recap, while the player is dead.
    Death,
    /// The lane opponent's power spikes, for a few seconds after each.
    Spikes,
}

impl Widget {
    /// In the order they take their places until the player moves them.
    pub const ALL: [Self; 6] = [Self::Pace, Self::Lane, Self::Jungle, Self::Build, Self::Death, Self::Spikes];
    /// Every widget's width.
    pub const WIDTH: f64 = 220.0;

    /// Its window's label, by which the page knows which widget to draw.
    #[must_use]
    pub const fn label(self) -> &'static str {
        match self {
            Self::Pace => "overlay-pace",
            Self::Lane => "overlay-lane",
            Self::Build => "overlay-build",
            Self::Death => "overlay-death",
            Self::Jungle => "overlay-jungle",
            Self::Spikes => "overlay-spikes",
        }
    }

    /// Its window's height: room for every line it can show at once, as measured in the preview.
    #[must_use]
    pub const fn height(self) -> f64 {
        match self {
            // Gold, CS a minute, the goal, CS and vision: five lines (176px).
            Self::Pace => 179.0,
            // A finished item and an ultimate at once, two lines each: four lines (145px).
            Self::Spikes => 148.0,
            // Level and CS against the lane opponent's: two lines (87px).
            Self::Lane => 90.0,
            // The first clear: one line (44px).
            Self::Jungle => 47.0,
            // The respawn, the killer, the reason and the goal, with room for six lines (203px).
            Self::Death => 206.0,
            // Skill, max, next item, gold, its parts on two rows, and path (225px).
            Self::Build => 228.0,
        }
    }
}

// Where League draws its own HUD, from Riot's HUD definitions as CommunityDragon publishes them
// (`https://raw.communitydragon.org/latest/game/clientstates/gameplay/ux/…/uibase.cdtb.bin.json`),
// each a set of `UiPositionRect`s on a 1600 x 1200 layout that scales with the screen's height and
// holds to the corner it is anchored at:
//
// - top right: the score header (`lol/lolgameheader`, y 0 to 59), the quest tracker
//   (`lol/questtrackers`, 125 to 193), the kill callouts (`lol/killcallouts`, from 264 down) and
//   the tips (`lol/tiptracker`, 550 to 620);
// - bottom right: the surrender vote (`lol/surrender`, from 548), the enemy respawn timers
//   (`lol/enemyrespawntimers`, from 730), the team frames (`lol/teamframes`, from 796) and the
//   minimap (`lol/lolminimap`, from 767);
// - bottom centre: the player's frame, stats, items and buffs (`lol/playerframe`, from 943);
// - top left: the target frame, shown for whatever the player clicks (`lol/targetframe`, 394 wide,
//   down to 240);
// - bottom left: the chat (`ChatAnchors` in `lol/lolminimap`, from 709 where the minimap is on the
//   left), and the minimap itself when the player flips it.
//
// So the right edge is taken from top to bottom, and the left edge is free between the target
// frame and the chat. The widgets stand there until the player moves them. The sizes are the
// layout's own, the largest League draws them: a smaller HUD scale only leaves more room.

/// The height of Riot's HUD layout.
const HUD_LAYOUT_HEIGHT: f64 = 1200.0;
/// Where the target frame ends on the layout, down from the top.
const TARGET_FRAME_BOTTOM: f64 = 240.0;
/// Where the chat begins on the layout, at its highest.
const CHAT_TOP: f64 = 709.0;
/// From the screen's left edge to the first column, and between two widgets, in logical pixels.
const EDGE: f64 = 20.0;
pub const GAP: f64 = 8.0;

/// Where each widget stands until the player moves it, from the top left of a screen `height`
/// logical pixels tall: down the left edge in the band League's HUD leaves free, under the target
/// frame and above the chat, in `Widget::ALL`'s order. Each goes in the first column with room for
/// it, so a taller screen takes them in fewer columns; one taller than the band itself starts a
/// column of its own.
#[must_use]
pub fn default_spots(height: f64) -> Vec<(Widget, (f64, f64))> {
    let top = height * TARGET_FRAME_BOTTOM / HUD_LAYOUT_HEIGHT + GAP;
    let bottom = height * CHAT_TOP / HUD_LAYOUT_HEIGHT - GAP;
    // How far down each column is filled.
    let mut columns: Vec<f64> = Vec::new();
    Widget::ALL
        .into_iter()
        .map(|widget| {
            let fits = |filled: &f64| filled + widget.height() <= bottom;
            let column = columns.iter().position(fits).unwrap_or_else(|| {
                columns.push(top);
                columns.len() - 1
            });
            let y = columns[column];
            columns[column] = y + widget.height() + GAP;
            #[expect(clippy::cast_precision_loss, reason = "a handful of columns")]
            let x = EDGE + (Widget::WIDTH + GAP) * column as f64;
            (widget, (x, y))
        })
        .collect()
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Overlay {
    /// Data Dragon version, for icons.
    pub version: String,
    pub champion: String,
    /// The player's role; `None` in a mode without roles, such as ARAM.
    pub role: Option<Role>,
    /// The player's minions and monsters. As the game reports them, which is in tens.
    pub cs: u32,
    pub cs_per_minute: f64,
    pub next_skill: Option<NextSkill>,
    /// The build's skill points, level by level.
    pub skill_order: Vec<Ability>,
    pub items: Vec<BuildItem>,
    /// The first item of `items` the player does not own. `None` once they own the whole path, or
    /// when the store data cannot price it.
    pub next_item: Option<NextItem>,
    /// The player's focus goal, filled in by the caller.
    pub goal: Option<crate::goals::Progress>,
    /// The player's CS against players on the same champion, role and patch at this minute.
    pub pace: Option<Pace>,
    /// The jungle clear against the player's fastest, filled in by the caller.
    pub clear: Option<crate::clear::Split>,
    /// The gold the player has earned against the usual by now, filled in by the caller.
    pub gold: Option<Gold>,
    /// The player's level, for the lane opponent's.
    pub level: u8,
    /// The player's vision score, filled in by the caller.
    pub vision: Option<Vision>,
    /// The enemy in the player's role, filled in by the caller.
    pub opponent: Option<Opponent>,
    /// What just made the lane opponent stronger, filled in by the caller.
    pub spikes: Vec<Spike>,
    /// While the player is dead, filled in by the caller.
    pub dead: Option<Dead>,
}

/// What the game's record says about the moment, for the overlay to fill itself in with.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Seen {
    pub clear: Option<crate::clear::Split>,
    /// Each death so far, as the after-game review keeps them.
    pub deaths: Vec<Death>,
    /// What each enemy got while Crit watched, oldest first.
    pub spiked: Vec<Spiked>,
    /// The player's own vision score by this moment in their games in the role, once enough say.
    pub usual_vision: Option<Spread>,
    /// When each enemy's champion usually spikes, by Data Dragon's champion id: the ones the
    /// stats know.
    pub usual: BTreeMap<String, UsualSpikes>,
}

impl Overlay {
    /// The overlay with what the game's record has seen of the moment. `name` names a champion by
    /// its Data Dragon id.
    #[must_use]
    pub fn seen(
        self,
        game: &LiveGame,
        seen: &Seen,
        store: &BTreeMap<u32, Item>,
        name: impl Fn(&str) -> String,
    ) -> Self {
        Self {
            clear: seen.clear,
            vision: Some(vision(game, seen.usual_vision)),
            opponent: opponent(game, &name),
            spikes: spikes(game, &seen.spiked, &seen.usual, store, &name),
            dead: dead(game, &seen.deaths, &name),
            ..self
        }
    }
}

/// The gold the player has earned so far, as the live screen counts it: to the coin, where the
/// game tells CS only in tens.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Gold {
    pub earned: u32,
    /// The middle of players on the champion and role by now; `None` in the first minute, past
    /// the benchmark's last, and without one.
    pub expected: Option<u32>,
    /// Where `earned` stands against the middle half of players, from when lanes settle.
    pub standing: Option<Standing>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Vision {
    pub score: u32,
    /// The player's own usual by this moment, `None` until enough of their games say.
    pub usual: Option<Usual>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Usual {
    pub typical: Spread,
    pub standing: Standing,
}

/// The enemy in the player's role, as the Tab scoreboard shows them.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Opponent {
    /// Their champion's name.
    pub champion: String,
    pub level: u8,
    /// Their minions and monsters. As the game reports them, which is in tens.
    /// `None` for an enemy jungler: the game tells only part of theirs, leaving out the camps they
    /// clear out of the player's team's sight. It told 30 for a Kha'Zix the Tab scoreboard showed
    /// at 106.
    pub cs: Option<u32>,
}

/// Something the Tab scoreboard just showed that makes the lane opponent stronger.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Spike {
    /// They finished one of their first legendary items.
    Item {
        /// Their champion's name.
        champion: String,
        item: Box<Item>,
        /// Seconds ahead of when their champion usually has that many items, when it came earlier
        /// than for three in four of its players.
        early: Option<f64>,
    },
    /// Their ultimate came, or grew a rank.
    Ultimate {
        champion: String,
        level: u8,
        /// Seconds ahead of when their champion usually reaches that level, when it came earlier
        /// than for three in four of its players.
        early: Option<f64>,
        /// The player has not reached that level themself yet.
        ahead: bool,
    },
}

/// When an enemy's champion usually spikes, in seconds into the game, as far as the stats know.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct UsualSpikes {
    /// Its first, second and third item.
    pub items: Vec<Spread>,
    /// Levels 6, 11 and 16.
    pub ultimates: Vec<Spread>,
}

/// How far ahead of `usual` something came `at`, when that is before its low end.
fn early(at: f64, usual: Option<&Spread>) -> Option<f64> {
    usual.filter(|u| at <= u.low).map(|u| u.mid - at)
}

/// The player waiting to respawn, and the death they are waiting out.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Dead {
    /// Seconds until the player is back.
    pub respawn: f64,
    /// The death as the after-game review keeps it. `None` until the game announces it.
    pub death: Option<Death>,
    /// The killer's champion name. `None` for a turret, minion or monster.
    pub killer: Option<String>,
}

/// Seconds the overlay warns of a power spike of the lane opponent's.
pub const FINISHED_FOR: f64 = 45.0;
/// Seconds it warns of any other enemy's: shorter, since five of them spike five times as often.
pub const OTHERS_FOR: f64 = 20.0;
/// How many of an enemy's legendary items are a power spike: a fourth changes little.
pub const SPIKE_ITEMS: usize = 3;
/// Gold from which an item that builds into nothing is a legendary. Data Dragon marks no rarity.
/// Every legendary costs 2,200 or more (support items are the cheapest), and no other finished
/// item more than 1,500 (Mejai's Soulstealer). Recipe depth would not do: Infinity Edge and
/// Rabadon's Deathcap are built from basic items only, and the tier-3 boots are as deep as any
/// legendary.
const LEGENDARY_GOLD: u32 = 2_000;

pub fn legendary(item: &Item) -> bool {
    item.finished && item.gold >= LEGENDARY_GOLD
}

/// The lane opponent, as the Tab scoreboard shows them.
fn opponent(game: &LiveGame, name: impl Fn(&str) -> String) -> Option<Opponent> {
    let line = game.lane_opponent()?;
    let cs = (game.position != Some(Role::Jungle)).then_some(line.cs);
    Some(Opponent { champion: name(&line.champion), level: line.level, cs })
}

/// The enemies' power spikes that still stand, the lane opponent's first and then top to support:
/// for each, the latest legendary they got and still hold, while it is one of their first
/// `SPIKE_ITEMS`, then the level their ultimate came or grew at. The lane opponent's stand
/// `FINISHED_FOR` seconds, the others' `OTHERS_FOR`. An item or an ultimate is early when it came
/// before the low end of `usual` for it; an ultimate is ahead until the player has the level too.
fn spikes(
    game: &LiveGame,
    spiked: &[Spiked],
    usual: &BTreeMap<String, UsualSpikes>,
    store: &BTreeMap<u32, Item>,
    name: impl Fn(&str) -> String,
) -> Vec<Spike> {
    let lane = game.lane_opponent().map(|line| line.champion.as_str());
    let mut enemies: Vec<&Line> = game.enemies().iter().collect();
    enemies.sort_by_key(|line| Some(line.champion.as_str()) != lane);
    let mut standing = Vec::new();
    for line in enemies {
        let stands = if Some(line.champion.as_str()) == lane { FINISHED_FOR } else { OTHERS_FOR };
        let recent = || {
            spiked
                .iter()
                .rev()
                .filter(|s| s.champion == line.champion && s.at >= game.game_time - stands)
                .map(|s| (s.at, s.what))
        };
        // The legendaries they hold: the latest is their first, second or third, or no spike.
        let held = line.items.iter().filter(|id| store.get(id).is_some_and(legendary)).count();
        let item = recent()
            .find_map(|(at, what)| match what {
                What::Item(id) if line.items.contains(&id) => {
                    store.get(&id).filter(|i| legendary(i)).map(|item| (at, item))
                }
                _ => None,
            })
            .filter(|_| held <= SPIKE_ITEMS);
        let level = recent().find_map(|(at, what)| match what {
            What::Ultimate(level) => Some((at, level)),
            What::Item(_) => None,
        });
        let usual = usual.get(&line.champion);
        standing.extend(item.map(|(at, item)| {
            let usually = usual.and_then(|u| u.items.get(held.checked_sub(1)?));
            Spike::Item { champion: name(&line.champion), item: Box::new(item.clone()), early: early(at, usually) }
        }));
        standing.extend(level.map(|(at, level)| {
            let rank = crate::spikes::ULTIMATE_LEVELS.iter().position(|&l| l == level);
            let usually = usual.and_then(|u| u.ultimates.get(rank?));
            Spike::Ultimate {
                champion: name(&line.champion),
                level,
                early: early(at, usually),
                ahead: game.level < level,
            }
        }));
    }
    standing
}

/// While the player is dead: the countdown, and the latest of `deaths` once the game has announced
/// the one they are waiting out.
fn dead(game: &LiveGame, deaths: &[Death], name: impl Fn(&str) -> String) -> Option<Dead> {
    let respawn = game.respawn?;
    let death = deaths.last().filter(|_| deaths.len() == game.deaths as usize).cloned();
    let killer = death.as_ref().and_then(|d| d.killer.as_deref()).map(name);
    Some(Dead { respawn, death, killer })
}

/// The player's vision score, and from when lanes settle where it stands against `usual`, their
/// own by this moment.
fn vision(game: &LiveGame, usual: Option<Spread>) -> Vision {
    let usual = usual.filter(|_| game.game_time >= SETTLED_MINUTE * 60.0);
    Vision {
        score: game.vision_score,
        usual: usual.map(|typical| Usual { typical, standing: Standing::of(f64::from(game.vision_score), typical) }),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Pace {
    pub cs: u32,
    /// Where CS usually stands at this point of the game.
    pub typical: Spread,
    pub standing: Standing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Standing {
    /// Above the middle half of players.
    Ahead,
    Even,
    /// Below the middle half of players.
    Behind,
}

impl Standing {
    /// Where `value` stands against the middle half of `typical`.
    fn of(value: f64, typical: Spread) -> Self {
        if value > typical.high {
            Self::Ahead
        } else if value < typical.low {
            Self::Behind
        } else {
            Self::Even
        }
    }
}

/// Vision has no usual to stand against until lanes settle.
const SETTLED_MINUTE: f64 = 3.0;

/// The benchmark at `time` seconds, between its minute marks. Minute 0 is no CS at all.
fn typical_at(spreads: &[Spread], time: f64) -> Option<Spread> {
    let minute = time / 60.0;
    #[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "a game's minute count")]
    let whole = minute.floor() as usize;
    let mark =
        |m: usize| if m == 0 { Some(Spread { low: 0.0, mid: 0.0, high: 0.0 }) } else { spreads.get(m - 1).copied() };
    let (before, after) = (mark(whole)?, mark(whole + 1)?);
    let t = minute.fract();
    let mix = |a: f64, b: f64| a + (b - a) * t;
    Some(Spread {
        low: mix(before.low, after.low),
        mid: mix(before.mid, after.mid),
        high: mix(before.high, after.high),
    })
}

#[must_use]
pub fn pace(game: &LiveGame, benchmark: &Benchmark) -> Option<Pace> {
    let typical = typical_at(&benchmark.cs, game.game_time)?;
    // Quiet until there is CS to speak of: the player's first, or the first players usually have by
    // now. It stops where the benchmark's data does.
    if game.creep_score == 0 && typical.mid < 1.0 {
        return None;
    }
    Some(Pace { cs: game.creep_score, typical, standing: Standing::of(f64::from(game.creep_score), typical) })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct NextSkill {
    pub ability: Ability,
    /// A skill point is waiting for it now, rather than at a later level.
    pub now: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct BuildItem {
    pub item: Item,
    pub owned: bool,
}

/// The build's next item, as the shop prices it for the player.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct NextItem {
    /// Gold still missing for it, once the parts the player holds are counted.
    pub gold: u32,
    /// Its recipe's parts: those the player lacks, cheapest first, then those they hold.
    pub parts: Vec<Part>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Part {
    pub item: Item,
    /// What the shop asks for it, less any of its own parts the player holds. `None` when held.
    pub price: Option<u32>,
    /// The gold in hand covers `price`.
    pub affordable: bool,
}

/// `store` is every item in the shop, by ID, to price the next item's components. `free_ranks` is
/// how many ranks of the ultimate the champion has without spending a point.
#[must_use]
pub fn derive(
    game: &LiveGame,
    version: &str,
    champion: &str,
    free_ranks: u8,
    build: &BuildView,
    store: &BTreeMap<u32, Item>,
    benchmark: Option<&Benchmark>,
) -> Overlay {
    let main = &build.main;
    let items = path(&main.core_items, &game.items, store);
    let next_item = items.iter().find(|step| !step.owned).and_then(|step| priced(step.item.id, game, store));
    Overlay {
        version: version.to_owned(),
        champion: champion.to_owned(),
        role: build.role,
        cs: game.creep_score,
        cs_per_minute: game.cs_per_minute(),
        next_skill: next_skill(&main.skill_order, game.ranks, game.level, free_ranks),
        skill_order: main.skill_order.clone(),
        items,
        next_item,
        goal: None,
        clear: None,
        gold: None,
        pace: benchmark.and_then(|b| pace(game, b)),
        level: game.level,
        vision: None,
        opponent: None,
        spikes: Vec::new(),
        dead: None,
    }
}

/// The build's items as the player follows them. The player wears one pair of boots, so whichever
/// pair they upgraded to takes the place of the build's: another pair is their answer to this
/// game, not a step still to buy. The first pair, which every pair is built from, takes no place.
fn path(core: &[Item], held: &[u32], store: &BTreeMap<u32, Item>) -> Vec<BuildItem> {
    let worn = held.iter().filter_map(|id| store.get(id)).find(|item| item.has_tag("Boots") && !item.from.is_empty());
    core.iter()
        .map(|item| match worn {
            Some(boots) if item.has_tag("Boots") && !held.contains(&item.id) => {
                BuildItem { item: boots.clone(), owned: true }
            }
            _ => BuildItem { item: item.clone(), owned: held.contains(&item.id) },
        })
        .collect()
}

/// Item `id` as the shop prices it for the player in `game`, part by part. `None` when a part of
/// its recipe is not in `store`.
fn priced(id: u32, game: &LiveGame, store: &BTreeMap<u32, Item>) -> Option<NextItem> {
    let mut held = game.items.clone();
    let mut parts = store
        .get(&id)?
        .from
        .iter()
        .map(|&part| {
            let price = if let Some(at) = held.iter().position(|&h| h == part) {
                held.swap_remove(at);
                None
            } else {
                Some(shop_price(part, &mut held, store)?)
            };
            let affordable = price.is_some_and(|p| p <= game.current_gold);
            Some(Part { item: store.get(&part)?.clone(), price, affordable })
        })
        .collect::<Option<Vec<_>>>()?;
    parts.sort_by_key(|p| p.price.map_or((true, 0), |price| (false, price)));
    let gold = shop_price(id, &mut game.items.clone(), store)?.saturating_sub(game.current_gold);
    Some(NextItem { gold, parts })
}

/// What the shop asks for item `id` from a player holding `held`: its full price less each
/// component in `held`, which buying it uses up. A part not held is priced the same way from its
/// own parts. `None` when a part of the recipe is not in `store`.
fn shop_price(id: u32, held: &mut Vec<u32>, store: &BTreeMap<u32, Item>) -> Option<u32> {
    let item = store.get(&id)?;
    item.from.iter().try_fold(item.gold, |price, &part| {
        let full = store.get(&part)?.gold;
        let paid = if let Some(at) = held.iter().position(|&h| h == part) {
            held.swap_remove(at);
            full
        } else {
            full.checked_sub(shop_price(part, held, store)?)?
        };
        price.checked_sub(paid)
    })
}

/// The first point of `order` the player has not spent. A player who strays from the order keeps
/// getting the build's next point for each skill, so one early mistake does not stall the advice.
/// A point waits for it now only while the player has one unspent: fewer points spent than levels
/// gained. Spending it on another skill than the one named uses it up all the same. `free_ranks`
/// of the ultimate came without a point, so they count as neither spent nor planned.
fn next_skill(order: &[Ability], mut ranks: [u8; 4], level: u8, free_ranks: u8) -> Option<NextSkill> {
    let ultimate = &mut ranks[Ability::R as usize];
    *ultimate = ultimate.saturating_sub(free_ranks);
    let spent: u32 = ranks.iter().map(|&r| u32::from(r)).sum();
    let now = spent < u32::from(level);
    let mut planned = [0u8; 4];
    order.iter().find_map(|&ability| {
        planned[ability as usize] += 1;
        (planned[ability as usize] > ranks[ability as usize]).then_some(NextSkill { ability, now })
    })
}

#[cfg(test)]
mod tests {
    use crit_types::RankFilter;

    use super::*;

    /// Each widget's spot as (label, column, top), on a screen `height` tall.
    fn spots(height: f64) -> Vec<(&'static str, u32, f64)> {
        default_spots(height)
            .into_iter()
            .map(|(widget, (x, y))| {
                #[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "a small whole number")]
                let column = ((x - EDGE) / (Widget::WIDTH + GAP)).round() as u32;
                (widget.label(), column, y)
            })
            .collect()
    }

    #[test]
    fn widgets_start_on_the_left_between_the_target_frame_and_the_chat() {
        // 1080p: League's target frame ends at 216 and its chat can begin at 638.
        let found = default_spots(1080.0);
        assert_eq!(found.len(), Widget::ALL.len());
        for (widget, (x, y)) in &found {
            assert!(*y >= 216.0, "{} would cover the target frame", widget.label());
            assert!(y + widget.height() <= 638.0, "{} would cover the chat", widget.label());
            assert!(*x >= EDGE);
        }
        for (i, (a, (ax, ay))) in found.iter().enumerate() {
            for (b, (bx, by)) in &found[i + 1..] {
                let apart = (ax - bx).abs() >= Widget::WIDTH || ay + a.height() <= *by || by + b.height() <= *ay;
                assert!(apart, "{} covers {}", a.label(), b.label());
            }
        }
        assert_eq!(
            spots(1080.0),
            [
                ("overlay-pace", 0, 224.0),
                ("overlay-lane", 0, 411.0),
                ("overlay-jungle", 0, 509.0),
                ("overlay-build", 1, 224.0),
                ("overlay-death", 2, 224.0),
                ("overlay-spikes", 1, 460.0),
            ]
        );
    }

    #[test]
    fn a_taller_screen_takes_the_widgets_in_fewer_columns() {
        let columns = |height| spots(height).iter().map(|s| s.1).max().unwrap_or(0) + 1;
        assert_eq!(columns(1080.0), 3);
        assert_eq!(columns(1440.0), 2);
        assert_eq!(columns(2160.0), 2);
    }

    #[test]
    fn on_a_screen_too_short_for_a_widget_it_still_gets_a_column_of_its_own() {
        // 1080p at 150% is 720 logical pixels: the band is 152 to 417.
        let found = spots(720.0);
        assert!(found.iter().all(|s| s.2 >= 144.0));
        let build = found.iter().find(|s| s.0 == "overlay-build").expect("the build widget");
        assert!((build.2 - 152.0).abs() < f64::EPSILON, "the build widget tops its own column");
    }
    use crate::{builds, ddragon};

    use Ability::{E, Q, R, W};

    fn game(level: u8, ranks: [u8; 4], items: &[u32]) -> LiveGame {
        LiveGame {
            game_time: 600.0,
            champion: "Ahri".into(),
            position: Some(Role::Middle),
            level,
            ranks,
            creep_score: 75,
            deaths: 0,
            items: items.to_vec(),
            ..LiveGame::default()
        }
    }

    async fn build() -> BuildView {
        let data = ddragon::tests::game_data().await;
        let patch = crit_types::Patch::from_ddragon_version("16.23.1").unwrap();
        let build = builds::mock(ddragon::tests::ahri().id, "Mage", Role::Middle, &patch, RankFilter::Emerald, &data);
        builds::resolve(&build.unwrap(), &data).unwrap()
    }

    #[test]
    fn follows_the_skill_order_one_point_at_a_time() {
        let order = [Q, W, E, Q, Q, R];
        assert_eq!(next_skill(&order, [0, 0, 0, 0], 1, 0), Some(NextSkill { ability: Q, now: true }));
        assert_eq!(next_skill(&order, [1, 0, 0, 0], 1, 0), Some(NextSkill { ability: W, now: false }), "for level 2");
        assert_eq!(next_skill(&order, [2, 1, 1, 0], 5, 0), Some(NextSkill { ability: Q, now: true }));
        assert_eq!(next_skill(&order, [3, 1, 1, 0], 6, 0), Some(NextSkill { ability: R, now: true }));
        assert_eq!(next_skill(&order, [3, 1, 1, 1], 6, 0), None, "the order is done");
    }

    #[test]
    fn a_player_off_the_order_gets_the_points_still_missing() {
        let order = [Q, W, E, Q, Q, R];
        // W at level 1 instead of Q: Q is still owed, for the point of level 2.
        assert_eq!(next_skill(&order, [0, 1, 0, 0], 1, 0), Some(NextSkill { ability: Q, now: false }));
        assert_eq!(next_skill(&order, [0, 1, 0, 0], 2, 0), Some(NextSkill { ability: Q, now: true }));
        // Two points in E: the build's points in Q come next, then R.
        assert_eq!(next_skill(&order, [1, 1, 2, 0], 4, 0), Some(NextSkill { ability: Q, now: false }));
        assert_eq!(next_skill(&order, [1, 1, 2, 0], 5, 0), Some(NextSkill { ability: Q, now: true }));
    }

    #[test]
    fn a_point_spent_on_another_skill_than_the_one_named_is_spent() {
        let order = [Q, W, E, Q, Q, R];
        // Level 4 names Q; the player takes W instead. No point waits, so nothing glows.
        assert_eq!(next_skill(&order, [1, 1, 1, 0], 4, 0), Some(NextSkill { ability: Q, now: true }));
        assert_eq!(next_skill(&order, [1, 2, 1, 0], 4, 0), Some(NextSkill { ability: Q, now: false }));
        // Two levels gained without spending: a point still waits after the first is spent.
        assert_eq!(next_skill(&order, [1, 2, 1, 0], 6, 0).map(|s| s.now), Some(true));
    }

    #[test]
    fn an_ultimate_that_starts_with_a_rank_took_no_point() {
        // Elise, Karma, Nidalee and Jayce have R at rank 1 from the first level.
        let order = [Q, W, E, Q, Q, R];
        assert_eq!(next_skill(&order, [0, 0, 0, 1], 1, 1), Some(NextSkill { ability: Q, now: true }));
        assert_eq!(next_skill(&order, [1, 0, 0, 1], 1, 1), Some(NextSkill { ability: W, now: false }));
        // At 6 the ultimate's point is the first it takes.
        assert_eq!(next_skill(&order, [3, 1, 1, 1], 6, 1), Some(NextSkill { ability: R, now: true }));
        assert_eq!(next_skill(&order, [3, 1, 1, 2], 6, 1), None);
    }

    fn benchmark() -> Benchmark {
        let spread = |mid: f64| Spread { low: mid - 10.0, mid, high: mid + 10.0 };
        Benchmark {
            champion: crit_types::ChampionId(103),
            role: Role::Middle,
            patch: crit_types::Patch::from_ddragon_version("16.23.1").unwrap(),
            rank: RankFilter::All,
            games: 500,
            cs: (1..=20).map(|m| spread(f64::from(m) * 7.0)).collect(),
            gold: vec![],
            core_item_times: vec![],
            ultimate_times: vec![],
        }
    }

    fn at(minutes: f64, cs: u32) -> LiveGame {
        LiveGame { game_time: minutes * 60.0, creep_score: cs, ..game(6, [3, 1, 1, 1], &[]) }
    }

    #[test]
    fn pace_compares_cs_with_the_middle_half_of_players() {
        let benchmark = benchmark();
        let even = pace(&at(10.0, 75), &benchmark).unwrap();
        assert_eq!((even.typical.mid, even.standing), (70.0, Standing::Even));
        assert_eq!(pace(&at(10.0, 81), &benchmark).unwrap().standing, Standing::Ahead);
        assert_eq!(pace(&at(10.0, 59), &benchmark).unwrap().standing, Standing::Behind);

        let between = pace(&at(9.5, 66), &benchmark).unwrap();
        assert!((between.typical.mid - 66.5).abs() < 1e-9, "half way between minutes 9 and 10");
    }

    #[test]
    fn pace_waits_for_the_first_cs_and_stops_where_the_data_does() {
        let benchmark = benchmark();
        assert_eq!(pace(&at(0.1, 0), &benchmark), None, "nobody has CS yet");
        assert!(pace(&at(0.1, 4), &benchmark).is_some(), "the player's first");
        assert!(pace(&at(1.0, 0), &benchmark).is_some(), "players usually have some by now");
        assert!(pace(&at(3.0, 21), &benchmark).is_some());
        assert!(pace(&at(19.5, 140), &benchmark).is_some());
        assert_eq!(pace(&at(20.0, 140), &benchmark), None, "no minute 21 to reach towards");
        assert_eq!(typical_at(&benchmark.cs, 30.0).map(|s| s.mid), Some(3.5), "from nothing at the start");
    }

    #[tokio::test]
    async fn checks_off_the_core_items_the_player_owns() {
        let build = build().await;
        let store = ddragon::tests::game_data().await.items;
        let first = build.main.core_items[0].id;

        let overlay = derive(&game(9, [5, 1, 3, 0], &[first, 1055, 3340]), "16.23.1", "Ahri", 0, &build, &store, None);

        assert_eq!(overlay.items.len(), build.main.core_items.len());
        assert!(overlay.items[0].owned);
        assert!(overlay.items[1..].iter().all(|i| !i.owned));
        assert_eq!(overlay.role, Some(Role::Middle));
        assert!((overlay.cs_per_minute - 7.5).abs() < 1e-9);
        assert_eq!(overlay.skill_order, build.main.skill_order);
    }

    #[tokio::test]
    async fn another_pair_of_boots_takes_the_place_of_the_builds() {
        let store = ddragon::tests::game_data().await.items;
        let mut build = build().await;
        // Luden's Echo, Sorcerer's Shoes, Rabadon's Deathcap; the player buys Mercury's Treads.
        build.main.core_items = [6655, 3020, 3089].map(|id| store[&id].clone()).to_vec();
        let path = |items: &[u32]| {
            let overlay = derive(&game(9, [5, 1, 3, 0], items), "16.23.1", "Ahri", 0, &build, &store, None);
            let next = overlay.items.iter().find(|i| !i.owned).map(|i| i.item.id);
            (overlay.items.iter().map(|i| (i.item.id, i.owned)).collect::<Vec<_>>(), next)
        };

        assert_eq!(path(&[6655, 3111]), (vec![(6655, true), (3111, true), (3089, false)], Some(3089)));
        assert_eq!(path(&[6655, 3020]).0[1], (3020, true), "the build's own pair stays itself");
        assert_eq!(
            path(&[6655, 1001]),
            (vec![(6655, true), (3020, false), (3089, false)], Some(3020)),
            "the first pair is a part of the build's, not another pair"
        );
    }

    #[tokio::test]
    async fn prices_the_next_item_with_the_components_the_player_holds() {
        let store = ddragon::tests::game_data().await.items;
        let mut build = build().await;
        // Luden's Echo, Sorcerer's Shoes, Rabadon's Deathcap.
        build.main.core_items = [6655, 3020, 3089].map(|id| store[&id].clone()).to_vec();
        let gold_for = |items: &[u32], gold: u32| {
            let game = LiveGame { current_gold: gold, ..game(9, [5, 1, 3, 0], items) };
            derive(&game, "16.23.1", "Ahri", 0, &build, &store, None).next_item.map(|next| next.gold)
        };

        assert_eq!(gold_for(&[3340], 412), Some(2750 - 412), "nothing of it built yet");
        // Lost Chapter, and Hextech Alternator's two Amplifying Tomes: 2750 - 1200 - 2 * 400 - 412.
        assert_eq!(gold_for(&[3802, 1052, 1052, 3340], 412), Some(338));
        assert_eq!(gold_for(&[6655, 1001], 500), Some(1100 - 300 - 500), "Sorcerer's Shoes over the Boots");
        assert_eq!(gold_for(&[6655, 1001], 900), Some(0), "the gold is there");
        assert_eq!(gold_for(&[6655, 3020, 1058], 0), Some(3500 - 1200), "one of the two rods held");
        assert_eq!(gold_for(&[6655, 3020, 3089], 0), None, "the path is done");

        // Bloodsong upgrades a support item the shop does not sell.
        build.main.core_items = vec![store[&3877].clone()];
        assert_eq!(derive(&game(9, [5, 1, 3, 0], &[]), "16.23.1", "Ahri", 0, &build, &store, None).next_item, None);
    }

    #[tokio::test]
    async fn lists_the_next_item_s_parts_cheapest_first_marking_those_in_reach_and_those_held() {
        let store = ddragon::tests::game_data().await.items;
        let mut build = build().await;
        // Black Cleaver: Phage (Ruby Crystal, Long Sword), Kindlegem, Pickaxe.
        build.main.core_items = vec![store[&3071].clone()];
        let parts_for = |items: &[u32], gold: u32| {
            let game = LiveGame { current_gold: gold, ..game(9, [5, 1, 3, 0], items) };
            let next = derive(&game, "16.23.1", "Ahri", 0, &build, &store, None).next_item.unwrap();
            next.parts.into_iter().map(|p| (p.item.id, p.price, p.affordable)).collect::<Vec<_>>()
        };

        assert_eq!(
            parts_for(&[], 850),
            [(3067, Some(800), true), (1037, Some(875), false), (3044, Some(1100), false)],
            "cheapest first, and only Kindlegem in reach"
        );
        assert_eq!(
            parts_for(&[1036, 3067], 700),
            [(3044, Some(750), false), (1037, Some(875), false), (3067, None, false)],
            "Phage less the Long Sword held, and the Kindlegem held last"
        );
    }

    #[tokio::test]
    async fn the_recorded_game_has_a_skill_to_level_at_every_snapshot_until_the_order_ends() {
        let build = build().await;
        let store = ddragon::tests::game_data().await.items;
        for name in ["early", "mid", "late"] {
            let path = format!("{}/../../../crates/lcu/fixtures/live/{name}.json", env!("CARGO_MANIFEST_DIR"));
            let data = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
            let game = lcu::live::parse(&data).unwrap();
            let overlay = derive(&game, "16.23.1", "Viego", 0, &build, &store, None);
            if game.level < 18 {
                assert!(overlay.next_skill.is_some(), "{name}");
            }
        }
    }

    fn live(name: &str) -> LiveGame {
        let path = format!("{}/../../../crates/lcu/fixtures/live/{name}.json", env!("CARGO_MANIFEST_DIR"));
        lcu::live::parse(&serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()).unwrap()
    }

    /// Names a champion the way Data Dragon does, for the few the fixtures hold.
    fn name(slug: &str) -> String {
        match slug {
            "KogMaw" => "Kog'Maw".into(),
            "JarvanIV" => "Jarvan IV".into(),
            other => other.into(),
        }
    }

    /// The recorded game a second after the player's second death, as the overlay fills it in.
    async fn recorded_death(seen: impl FnOnce(&crate::history::Tape) -> Seen) -> Overlay {
        let build = build().await;
        let store = ddragon::tests::game_data().await.items;
        let game = live("dead");
        let mut tape = crate::history::Tape::default();
        tape.update(&game);
        derive(&game, "16.23.1", "Viego", 0, &build, &store, None).seen(&game, &seen(&tape), &store, name)
    }

    #[tokio::test]
    async fn while_dead_the_overlay_counts_down_to_the_respawn_and_explains_the_death_as_the_review_does() {
        let overlay = recorded_death(|tape| Seen { deaths: tape.deaths().to_vec(), ..Seen::default() }).await;
        let dead = overlay.dead.unwrap();
        assert!((dead.respawn - 23.73).abs() < 0.01, "{}", dead.respawn);
        let death = dead.death.unwrap();
        assert_eq!(
            (death.at, death.killer.as_deref(), death.killer_level, death.level, death.enemies),
            (753, Some("KogMaw"), Some(8), 8, 3),
            "Kog'Maw, with Jarvan IV and Teemo"
        );
        assert_eq!(dead.killer.as_deref(), Some("Kog'Maw"));

        let unannounced = recorded_death(|tape| Seen { deaths: tape.deaths()[..1].to_vec(), ..Seen::default() }).await;
        assert_eq!(unannounced.dead.map(|d| (d.death, d.killer)), Some((None, None)), "the countdown alone");

        let alive = LiveGame { respawn: None, ..live("dead") };
        assert_eq!(super::dead(&alive, &[], name), None);
    }

    #[tokio::test]
    async fn the_overlay_shows_cs_as_the_game_reports_it_for_the_player_and_the_lane_opponent() {
        let shown = recorded_death(|_| Seen::default()).await;
        assert_eq!(shown.cs, 80, "the game's own count, with nothing added between its tens");
        assert_eq!(shown.opponent.unwrap().cs, None, "an enemy jungler's CS is not told");
        // In a lane the opponent's CS is told, as the game reports it.
        let laning = LiveGame { position: Some(Role::Middle), ..live("dead") };
        let theirs = laning.lane_opponent().unwrap().cs;
        assert_eq!(opponent(&laning, name).unwrap().cs, Some(theirs));
    }

    #[tokio::test]
    async fn names_the_lane_opponent_and_every_enemys_power_spikes() {
        let now = live("dead").game_time;
        let seen = |got: Vec<(&'static str, f64, What)>| async move {
            let spiked =
                got.into_iter().map(|(champion, ago, what)| Spiked { champion: champion.into(), at: now - ago, what });
            let overlay = recorded_death(|_| Seen { spiked: spiked.collect(), ..Seen::default() }).await;
            (overlay.opponent.unwrap(), overlay.spikes)
        };
        let (quiet, spikes) = seen(vec![]).await;
        assert_eq!((quiet.champion.as_str(), quiet.level, spikes), ("Jarvan IV", 8, vec![]));
        assert_eq!(quiet.cs, None, "the game tells only part of an enemy jungler's CS");
        // Profane Hydra, then a Long Sword: the latest legendary is named, then the ultimate.
        let jarvan = |what| ("JarvanIV", 0.0, what);
        let (_, spikes) =
            seen(vec![jarvan(What::Item(6698)), jarvan(What::Item(1036)), jarvan(What::Ultimate(6))]).await;
        assert!(
            matches!(&spikes[..], [Spike::Item { champion, item, early: None }, Spike::Ultimate { level: 6, .. }]
                if champion == "Jarvan IV" && item.name == "Profane Hydra"),
            "{spikes:?}"
        );
        assert_eq!(seen(vec![jarvan(What::Item(1036))]).await.1, vec![], "a component is no legendary");
        assert_eq!(seen(vec![jarvan(What::Item(3031))]).await.1, vec![], "no longer on the scoreboard");
        // Any enemy's spike is told, the lane opponent's first whatever the order they came in.
        let (_, spikes) = seen(vec![("KogMaw", 0.0, What::Ultimate(11)), jarvan(What::Ultimate(6))]).await;
        let told: Vec<_> = spikes
            .iter()
            .map(|s| match s {
                Spike::Ultimate { champion, level, .. } => (champion.as_str(), *level),
                Spike::Item { .. } => unreachable!(),
            })
            .collect();
        assert_eq!(told, [("Jarvan IV", 6), ("Kog'Maw", 11)]);
        // Half a minute on, the lane opponent's still stands and another enemy's is over.
        let (_, spikes) = seen(vec![("KogMaw", 30.0, What::Ultimate(11)), ("JarvanIV", 30.0, What::Ultimate(6))]).await;
        assert!(
            matches!(&spikes[..], [Spike::Ultimate { champion, level: 6, .. }] if champion == "Jarvan IV"),
            "{spikes:?}"
        );
    }

    #[tokio::test]
    async fn a_spike_is_one_of_the_first_three_items_and_says_when_it_came_early() {
        let store = ddragon::tests::game_data().await.items;
        // Profane Hydra, Infinity Edge, Black Cleaver and Death's Dance: legendaries all.
        let four = [6698, 3031, 3071, 6333];
        assert!(four.iter().all(|id| store.get(id).is_some_and(legendary)));
        let holding = |items: &[u32]| {
            let mut game = LiveGame { level: 5, ..live("dead") };
            for team in &mut game.teams {
                for line in team.players.iter_mut().filter(|line| line.champion == "JarvanIV") {
                    line.items = [0; 7];
                    line.items[..items.len()].copy_from_slice(items);
                }
            }
            game
        };
        let told = |game: &LiveGame, got: What, usual: &[f64]| {
            let spiked = [Spiked { champion: "JarvanIV".into(), at: game.game_time, what: got }];
            let spread = |&mid: &f64| Spread { low: mid - 60.0, mid, high: mid + 60.0 };
            // The same times stand for the items and for the ultimate's levels.
            let times: Vec<Spread> = usual.iter().map(spread).collect();
            let usual = UsualSpikes { items: times.clone(), ultimates: times };
            spikes(game, &spiked, &BTreeMap::from([("JarvanIV".to_owned(), usual)]), &store, name)
        };
        let third = holding(&four[..3]);
        let now = third.game_time;
        // On time for a third item: a spike, and not an early one. Without the usual, the same.
        for usual in [&[0.0, 0.0, now][..], &[]] {
            let spikes = told(&third, What::Item(3071), usual);
            assert!(
                matches!(&spikes[..], [Spike::Item { item, early: None, .. }] if item.name == "Black Cleaver"),
                "{spikes:?}"
            );
        }
        // Two minutes ahead of the usual third item, which is before most have it.
        let spikes = told(&third, What::Item(3071), &[0.0, 0.0, now + 120.0]);
        assert!(
            matches!(&spikes[..], [Spike::Item { early: Some(by), .. }] if (by - 120.0).abs() < 0.01),
            "{spikes:?}"
        );
        // The same item as their second is read against the usual second.
        let spikes = told(&holding(&four[1..3]), What::Item(3071), &[0.0, now + 90.0, 0.0]);
        assert!(matches!(&spikes[..], [Spike::Item { early: Some(by), .. }] if (by - 90.0).abs() < 0.01), "{spikes:?}");
        assert_eq!(told(&holding(&four), What::Item(6333), &[]), vec![], "a fourth item is no spike");
        // An ultimate is ahead until the player has the level too.
        let ahead = |game: &LiveGame| match &told(game, What::Ultimate(6), &[])[..] {
            [Spike::Ultimate { level: 6, ahead, .. }] => *ahead,
            other => panic!("{other:?}"),
        };
        assert!(ahead(&third));
        assert!(!ahead(&LiveGame { level: 6, ..third.clone() }));
        // And early when it came before most of their champion have that level: 11 is the second.
        let early = |level: u8, usual: &[f64]| match &told(&third, What::Ultimate(level), usual)[..] {
            [Spike::Ultimate { early, .. }] => *early,
            other => panic!("{other:?}"),
        };
        assert_eq!(early(11, &[0.0, now, 0.0]), None, "on time");
        assert_eq!(early(11, &[]), None, "the stats do not say");
        assert!(early(11, &[0.0, now + 75.0, 0.0]).is_some_and(|by| (by - 75.0).abs() < 0.01));
        assert!(early(6, &[now + 60.0]).is_some_and(|by| (by - 60.0).abs() < 0.01));
    }

    #[tokio::test]
    async fn a_legendary_is_any_finished_item_of_2000_gold_or_more() {
        let store = ddragon::tests::game_data().await.items;
        let legendaries = |ids: &[u32]| ids.iter().map(|id| legendary(&store[id])).collect::<Vec<_>>();
        // Infinity Edge and Rabadon's Deathcap are built from basic items alone; Zeke's Convergence
        // is a support's legendary.
        assert_eq!(legendaries(&[3031, 3089, 3050, 6698]), [true; 4]);
        // Swiftmarch is tier-3 boots, Mejai's a stacking item, Phage a component, Doran's a start.
        assert_eq!(legendaries(&[3170, 3041, 3044, 1056]), [false; 4]);
    }

    #[tokio::test]
    async fn vision_stands_against_the_players_own_usual_once_lanes_settle() {
        let usual = Spread { low: 8.0, mid: 10.0, high: 12.0 };
        let vision = |minutes: f64, score: u32, usual: Option<Spread>| {
            let game = LiveGame { game_time: minutes * 60.0, vision_score: score, ..game(6, [3, 1, 1, 1], &[]) };
            super::vision(&game, usual)
        };
        assert_eq!(vision(2.9, 1, Some(usual)), Vision { score: 1, usual: None }, "no usual before 3:00");
        assert_eq!(vision(12.0, 9, None), Vision { score: 9, usual: None }, "the number alone");
        let standing = |score| vision(12.0, score, Some(usual)).usual.map(|u| u.standing);
        assert_eq!(
            [standing(13), standing(10), standing(7)],
            [Some(Standing::Ahead), Some(Standing::Even), Some(Standing::Behind)]
        );

        let overlay = recorded_death(|_| Seen { usual_vision: Some(usual), ..Seen::default() }).await;
        assert_eq!(overlay.vision.map(|v| v.score), Some(10));
        assert_eq!(overlay.level, 8);
    }
}
