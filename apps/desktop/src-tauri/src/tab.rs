//! The Tab key, which holds the scoreboard open in game. While a game runs and Tab is down, the
//! overlay's widgets come forward: fully opaque, and the player can drag each with the left button.
//! The mouse passes through them all the while, so a click on one still reaches the game: the drag
//! is read from the mouse itself. Where they leave each is kept in the player's settings for the
//! next game.

use std::collections::BTreeMap;
use std::path::Path;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::sync::watch;

use crate::overlay::Widget;

/// How often the key is read: quick enough to follow a short look at the scoreboard.
pub const POLL: Duration = Duration::from_millis(30);

/// How often the mouse is read while the overlay is held: quick enough for a widget to follow it.
pub const DRAG_POLL: Duration = Duration::from_millis(8);

/// Reads `tab_down` every `interval` while `game` says a game runs, and reports each change of
/// whether the overlay is held forward. While it is held, it reads every `DRAG_POLL` at most and
/// calls `while_held` after each reading. A game that ends lets it go. Between games it waits for
/// `game` to change, and it stops once the sender is gone.
pub async fn watch(
    mut game: watch::Receiver<bool>,
    interval: Duration,
    mut tab_down: impl FnMut() -> bool,
    mut on_change: impl FnMut(bool),
    mut while_held: impl FnMut(),
) {
    let mut held = false;
    loop {
        let running = *game.borrow_and_update();
        let now = running && tab_down();
        if now != held {
            held = now;
            on_change(held);
        }
        if held {
            while_held();
        }
        if running {
            tokio::time::sleep(if held { interval.min(DRAG_POLL) } else { interval }).await;
        } else if game.changed().await.is_err() {
            return;
        }
    }
}

/// Whether Tab is down now, whichever window has the focus.
#[cfg(windows)]
#[must_use]
pub fn tab_down() -> bool {
    winsafe::GetAsyncKeyState(winsafe::co::VK::TAB)
}

/// League runs only on Windows, so elsewhere Tab never holds the overlay.
#[cfg(not(windows))]
#[must_use]
pub fn tab_down() -> bool {
    false
}

/// The left mouse button and where the cursor is on the screen, in physical pixels. `None` when
/// Windows will not say.
#[cfg(windows)]
#[must_use]
pub fn mouse() -> Option<(bool, (i32, i32))> {
    let at = winsafe::GetCursorPos().ok()?;
    Some((winsafe::GetAsyncKeyState(winsafe::co::VK::LBUTTON), (at.x, at.y)))
}

/// League runs only on Windows, so elsewhere nothing is dragged.
#[cfg(not(windows))]
#[must_use]
pub fn mouse() -> Option<(bool, (i32, i32))> {
    None
}

/// A widget dragged by the left button while the overlay is held, read from the mouse one reading
/// after the other.
#[derive(Debug, Default)]
pub struct Drag {
    pressed: bool,
    /// The widget held, by its place in the spots, and where on it the cursor took hold.
    grip: Option<(usize, i32, i32)>,
}

impl Drag {
    /// A drag that starts with the button as it is now: one already down takes hold of nothing.
    #[must_use]
    pub fn starting(pressed: bool) -> Self {
        Self { pressed, grip: None }
    }

    /// Takes one reading of the mouse. A press on one of `spots`, asked for only on a press, takes
    /// hold of that widget until the button comes up. Says which widget is held and where its
    /// corner belongs now.
    pub fn follow(
        &mut self,
        pressed: bool,
        (x, y): (i32, i32),
        spots: impl FnOnce() -> Vec<Spot>,
    ) -> Option<(usize, (i32, i32))> {
        if !pressed {
            self.grip = None;
        } else if !self.pressed {
            self.grip = spots().iter().enumerate().find(|(_, s)| s.holds(x, y)).map(|(i, s)| (i, x - s.x, y - s.y));
        }
        self.pressed = pressed;
        self.grip.map(|(widget, dx, dy)| (widget, (x - dx, y - dy)))
    }
}

/// A widget's top-left corner where the player left it, in physical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Placement {
    pub x: i32,
    pub y: i32,
}

/// A widget's window on the screen, in physical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Spot {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

impl Spot {
    fn holds(&self, x: i32, y: i32) -> bool {
        (self.x..self.x + self.width).contains(&x) && (self.y..self.y + self.height).contains(&y)
    }

    fn meets(&self, other: &Self) -> bool {
        self.x < other.x + other.width
            && other.x < self.x + self.width
            && self.y < other.y + other.height
            && other.y < self.y + self.height
    }

    /// The spot nearest `self` that covers none of `taken`: under whatever is in the way, `gap`
    /// apart, and once that passes the screen's `bottom`, a column further in from the same
    /// height: towards the middle of the screen, which spans `left` to `right`. A screen too full
    /// to find one before the far edge keeps `self`.
    #[must_use]
    pub fn clear_of(self, taken: &[Self], gap: i32, (left, right, bottom): (i32, i32, i32)) -> Self {
        let inwards = if self.x + self.width / 2 < left + (right - left) / 2 { 1 } else { -1 };
        let mut spot = self;
        while spot.x >= left && spot.x + spot.width <= right {
            let Some(under) = taken.iter().filter(|t| t.meets(&spot)).map(|t| t.y + t.height + gap).max() else {
                return spot;
            };
            if under + spot.height <= bottom {
                spot.y = under;
            } else {
                spot = Self { x: spot.x + inwards * (spot.width + gap), y: self.y, ..spot };
            }
        }
        self
    }
}

/// Where each widget was left before the player's settings kept it: one file a widget, in
/// `data_dir`. The player's numbers have the file of the overlay that was one window.
#[must_use]
pub fn placements_before_settings(data_dir: &Path) -> BTreeMap<String, Placement> {
    Widget::ALL
        .into_iter()
        .filter_map(|widget| {
            let file = match widget {
                Widget::Pace => "overlay.json",
                Widget::Lane => "overlay-lane.json",
                Widget::Build => "overlay-build.json",
                // Newer than the files: they were never left anywhere in one.
                Widget::Jungle | Widget::Death | Widget::Spikes => return None,
            };
            let bytes = std::fs::read(data_dir.join(file)).ok()?;
            Some((widget.label().to_owned(), serde_json::from_slice(&bytes).ok()?))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, Mutex};

    use super::*;

    /// Runs the watcher over a Tab key that reads `keys` in turn, then stays up.
    fn start(
        game: watch::Receiver<bool>,
        keys: Vec<bool>,
    ) -> (tokio::task::JoinHandle<()>, tokio::sync::mpsc::UnboundedReceiver<bool>, Arc<Mutex<usize>>) {
        let reads = Arc::new(Mutex::new(0));
        let counted = Arc::clone(&reads);
        let (tx, rx) = tokio::sync::mpsc::unbounded_channel();
        let task = tokio::spawn(watch(
            game,
            Duration::from_millis(1),
            move || {
                let mut n = counted.lock().unwrap();
                *n += 1;
                keys.get(*n - 1).copied().unwrap_or(false)
            },
            move |held| {
                let _ = tx.send(held);
            },
            || {},
        ));
        (task, rx, reads)
    }

    #[tokio::test]
    async fn holds_the_overlay_while_tab_is_down_in_a_game() {
        let (_game, running) = watch::channel(true);
        let (task, mut changes, _) = start(running, vec![false, true, true, true, false, true]);

        assert_eq!(changes.recv().await, Some(true));
        assert_eq!(changes.recv().await, Some(false));
        assert_eq!(changes.recv().await, Some(true));
        assert_eq!(changes.recv().await, Some(false), "the key stays up after the script");
        task.abort();
    }

    #[tokio::test]
    async fn a_game_that_ends_lets_go_and_tab_is_not_read_between_games() {
        let (game, running) = watch::channel(true);
        let (task, mut changes, reads) = start(running, vec![true; 1000]);
        assert_eq!(changes.recv().await, Some(true));

        game.send_replace(false);
        assert_eq!(changes.recv().await, Some(false));
        let rested = *reads.lock().unwrap();
        tokio::time::sleep(Duration::from_millis(20)).await;
        assert_eq!(*reads.lock().unwrap(), rested, "no reads without a game");

        game.send_replace(true);
        assert_eq!(changes.recv().await, Some(true), "the next game reads it again");
        task.abort();
    }

    #[tokio::test]
    async fn stops_when_nothing_can_start_a_game_any_more() {
        let (game, running) = watch::channel(false);
        let (task, _changes, _) = start(running, vec![]);
        drop(game);
        tokio::time::timeout(Duration::from_secs(1), task).await.unwrap().unwrap();
    }

    #[test]
    fn a_press_on_a_widget_drags_it_until_the_button_comes_up() {
        let spots =
            || vec![Spot { x: 100, y: 100, width: 220, height: 90 }, Spot { x: 100, y: 300, width: 220, height: 90 }];
        let mut drag = Drag::starting(false);
        assert_eq!(drag.follow(false, (150, 320), spots), None, "the mouse over a widget holds nothing");
        assert_eq!(drag.follow(true, (150, 320), spots), Some((1, (100, 300))), "a press takes hold where it lands");
        assert_eq!(drag.follow(true, (400, 50), spots), Some((1, (350, 30))), "and the widget follows the cursor");
        assert_eq!(drag.follow(false, (400, 50), spots), None);
        // A press beside the widgets holds nothing, also once the cursor crosses one.
        assert_eq!(drag.follow(true, (10, 10), spots), None);
        assert_eq!(drag.follow(true, (150, 150), || panic!("spots are read on a press only")), None);
        // A button already down when Tab went down takes hold of nothing.
        let mut late = Drag::starting(true);
        assert_eq!(late.follow(true, (150, 150), spots), None);
        assert_eq!(late.follow(false, (150, 150), spots), None);
        assert_eq!(late.follow(true, (150, 150), spots), Some((0, (100, 100))));
    }

    #[tokio::test]
    async fn the_mouse_is_read_only_while_the_overlay_is_held() {
        let (_game, running) = watch::channel(true);
        let keys = [false, true, true, false];
        let (mut read, readings) = (0, Arc::new(Mutex::new(0)));
        let counted = Arc::clone(&readings);
        let (tx, mut changes) = tokio::sync::mpsc::unbounded_channel();
        let task = tokio::spawn(watch(
            running,
            Duration::from_millis(1),
            move || {
                read += 1;
                keys.get(read - 1).copied().unwrap_or(false)
            },
            move |held| {
                let _ = tx.send(held);
            },
            move || *counted.lock().unwrap() += 1,
        ));
        assert_eq!(changes.recv().await, Some(true));
        assert_eq!(changes.recv().await, Some(false));
        tokio::time::sleep(Duration::from_millis(10)).await;
        assert_eq!(*readings.lock().unwrap(), 2, "once a reading of Tab down");
        task.abort();
    }

    #[test]
    fn a_widget_goes_under_what_is_in_its_way_and_a_column_inwards_at_the_bottom() {
        let spot = |x, y, height| Spot { x, y, width: 220, height };
        let free = spot(1680, 120, 148);
        assert_eq!(free.clear_of(&[spot(1000, 120, 90)], 8, (0, 1920, 1080)), free, "nothing in the way");
        // Under the widget it covers, then under the one it would cover there.
        let taken = [spot(1600, 200, 90), spot(1680, 300, 119)];
        assert_eq!(free.clear_of(&taken, 8, (0, 1920, 1080)), spot(1680, 427, 148));
        // No room left under it: a column towards the middle, from the same height, clear of what stands there.
        assert_eq!(free.clear_of(&taken, 8, (0, 1920, 500)), spot(1452, 298, 148));
        // From the left edge, the middle is to the right.
        let near = spot(20, 224, 148);
        assert_eq!(near.clear_of(&[spot(20, 224, 400)], 8, (0, 1920, 700)), spot(248, 224, 148));
        // A screen too full keeps the spot asked for.
        let wall: Vec<Spot> = (0..8).map(|i| Spot { x: 1680 - i * 228, y: 0, width: 228, height: 1080 }).collect();
        assert_eq!(free.clear_of(&wall, 8, (0, 1920, 1080)), free);
    }

    #[test]
    fn reads_where_each_widget_was_left_before_settings_kept_it() {
        let dir = tempfile::tempdir().unwrap();
        assert!(placements_before_settings(dir.path()).is_empty());
        std::fs::write(dir.path().join("overlay.json"), r#"{"x":1650,"y":-40}"#).unwrap();
        std::fs::write(dir.path().join("overlay-build.json"), "not json").unwrap();
        let found = placements_before_settings(dir.path());
        assert_eq!(found, BTreeMap::from([("overlay-pace".to_owned(), Placement { x: 1650, y: -40 })]));
    }
}
