//! The enemy five's power spikes, read off the scoreboard as the game runs: each item an enemy gets
//! and each level their ultimate comes or grows at, with when.

use std::collections::BTreeMap;

use lcu::live::LiveGame;

/// The levels at which a champion's ultimate comes and grows.
pub const ULTIMATE_LEVELS: [u8; 3] = [6, 11, 16];

/// What an enemy got.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum What {
    /// An item, by its id: any item, a component as much as a legendary.
    Item(u32),
    /// The level (6, 11 or 16) their ultimate came or grew at.
    Ultimate(u8),
}

/// One thing an enemy got while Crit watched.
#[derive(Debug, Clone, PartialEq)]
pub struct Spiked {
    /// Data Dragon's champion id.
    pub champion: String,
    /// Seconds into the game.
    pub at: f64,
    pub what: What,
}

/// An enemy as the scoreboard last showed them.
#[derive(Debug, Clone, Default)]
struct Enemy {
    items: Vec<u32>,
    level: u8,
}

/// Each enemy across the snapshots of one game.
#[derive(Debug, Clone, Default)]
pub struct Watch {
    enemies: BTreeMap<String, Enemy>,
    spiked: Vec<Spiked>,
}

impl Watch {
    /// Everything the enemies got while the watch ran, oldest first. What an enemy held or had
    /// reached when they were first seen is not in it, as when Crit opens mid-game.
    #[must_use]
    pub fn spiked(&self) -> &[Spiked] {
        &self.spiked
    }

    pub fn update(&mut self, game: &LiveGame) {
        for line in game.enemies() {
            let known = self.enemies.contains_key(&line.champion);
            let enemy = self.enemies.entry(line.champion.clone()).or_default();
            let mut got = |what| {
                if known {
                    self.spiked.push(Spiked { champion: line.champion.clone(), at: game.game_time, what });
                }
            };
            for &item in line.items.iter().filter(|&&id| id != 0) {
                if !enemy.items.contains(&item) {
                    enemy.items.push(item);
                    got(What::Item(item));
                }
            }
            // Two levels between readings: none is missed.
            (enemy.level + 1..=line.level).filter(|l| ULTIMATE_LEVELS.contains(l)).for_each(|l| got(What::Ultimate(l)));
            enemy.level = enemy.level.max(line.level);
        }
    }
}

#[cfg(test)]
mod tests {
    use lcu::scoreboard::{Line, Team};

    use super::*;
    use crate::history::tests::line;

    fn at(seconds: f64, enemies: Vec<Line>) -> LiveGame {
        LiveGame {
            game_time: seconds,
            teams: [
                Team { won: None, players: vec![Line { me: true, ..line("Ahri", 0) }] },
                Team { won: None, players: enemies },
            ],
            ..LiveGame::default()
        }
    }

    #[test]
    fn notes_each_item_every_enemy_gets_but_not_those_held_when_the_watch_began() {
        let held = |champion: &str, items: [u32; 7]| Line { items, ..line(champion, 0) };
        let mut watch = Watch::default();
        // Crit opened mid-game, with Zhonya's Hourglass and the ward already held.
        watch.update(&at(600.0, vec![held("Syndra", [3157, 0, 0, 0, 0, 0, 3340]), held("Zed", [0; 7])]));
        assert_eq!(watch.spiked(), []);
        watch.update(&at(601.0, vec![held("Syndra", [3157, 1058, 0, 0, 0, 0, 3340]), held("Zed", [0; 7])]));
        watch.update(&at(
            700.0,
            vec![held("Syndra", [3157, 0, 0, 0, 4645, 0, 3340]), held("Zed", [6692, 0, 0, 0, 0, 0, 0])],
        ));
        watch.update(&at(
            701.0,
            vec![held("Syndra", [3157, 0, 0, 0, 4645, 0, 3340]), held("Zed", [6692, 0, 0, 0, 0, 0, 0])],
        ));
        let got: Vec<_> = watch.spiked().iter().map(|s| (s.champion.as_str(), s.at, s.what)).collect();
        assert_eq!(
            got,
            [
                ("Syndra", 601.0, What::Item(1058)),
                ("Syndra", 700.0, What::Item(4645)),
                ("Zed", 700.0, What::Item(6692)),
            ],
            "each once, oldest first"
        );
    }

    #[test]
    fn notes_when_an_enemys_ultimate_comes_or_grows_but_not_a_level_held_when_the_watch_began() {
        let level = |level: u8| vec![Line { level, ..line("Syndra", 0) }];
        let mut watch = Watch::default();
        // Crit opened mid-game, with level 6 already reached.
        watch.update(&at(400.0, level(6)));
        watch.update(&at(500.0, level(7)));
        assert_eq!(watch.spiked(), [], "level 7 is no spike");
        // Two levels between readings: 11 is not missed.
        watch.update(&at(800.0, level(10)));
        watch.update(&at(801.0, level(12)));
        assert_eq!(watch.spiked(), [Spiked { champion: "Syndra".into(), at: 801.0, what: What::Ultimate(11) }]);
    }
}
