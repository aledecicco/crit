//! The lobby the player is in, for the home screen: who is in it with them, and the group they
//! make by the games they played together.

use std::collections::HashMap;
use std::sync::Mutex;

use crit_types::Role;
use lcu::import::Rest;
use serde::Serialize;

use crate::groups;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Member {
    /// Empty for a player the client does not name.
    pub name: String,
    /// Their Riot ID, to open their profile by.
    pub riot_id: Option<String>,
    /// Their profile icon, by Data Dragon id.
    pub icon: u32,
    pub me: bool,
    pub leader: bool,
    /// The roles they picked, first choice first.
    pub roles: Vec<Role>,
}

/// The player's lobby with someone else in it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Party {
    pub queue_id: u16,
    /// The player first, then the others by PUUID: the order of `group`'s members.
    pub members: Vec<Member>,
    /// What the games all of them played together say. `None` before two such games.
    pub group: Option<groups::Group>,
}

/// What is kept between two looks at the lobby.
#[derive(Debug, Default)]
pub struct Parties {
    /// Riot IDs the client gave, by PUUID.
    named: Mutex<HashMap<String, (String, String)>>,
    /// Who was in the lobby at the last look, the player first.
    last: Mutex<Vec<String>>,
}

impl Parties {
    /// The lobby the client shows, when someone is in it with the player. The player's games are
    /// read again from the client's history each time the lobby's players change.
    pub async fn now(&self, rest: &Rest, store: &groups::Store) -> Option<Party> {
        let party = lcu::lobby::party(rest).await.ok().flatten()?;
        let mut members = party.members;
        members.sort_by(|a, b| b.me.cmp(&a.me).then_with(|| a.puuid.cmp(&b.puuid)));
        let (me, others) = members.split_first().filter(|(me, others)| me.me && !others.is_empty())?;
        let puuids: Vec<String> = members.iter().map(|m| m.puuid.clone()).collect();
        if *lock(&self.last) != puuids {
            store.refresh(rest, &me.puuid).await;
            *lock(&self.last) = puuids;
        }
        let others: Vec<&str> = others.iter().map(|m| m.puuid.as_str()).collect();
        let group = store.party(&me.puuid, &others);

        let mut shown = Vec::with_capacity(members.len());
        for (i, member) in members.iter().enumerate() {
            let named = self.named(rest, &member.puuid).await;
            let played = group.as_ref().and_then(|g| g.members.get(i));
            shown.push(Member {
                name: named
                    .as_ref()
                    .map(|(name, _)| name.clone())
                    .or_else(|| played.map(|m| m.name.clone()))
                    .unwrap_or_default(),
                riot_id: named
                    .map(|(name, tag)| format!("{name}#{tag}"))
                    .or_else(|| played.and_then(|m| m.riot_id.clone())),
                icon: member.icon,
                me: member.me,
                leader: member.leader,
                roles: member.roles.clone(),
            });
        }
        Some(Party { queue_id: party.queue_id, members: shown, group })
    }

    /// The Riot ID of `puuid`, asked of the client once.
    async fn named(&self, rest: &Rest, puuid: &str) -> Option<(String, String)> {
        if let Some(known) = lock(&self.named).get(puuid) {
            return Some(known.clone());
        }
        let named = lcu::lobby::riot_id(rest, puuid).await.ok().flatten()?;
        lock(&self.named).insert(puuid.to_owned(), named.clone());
        Some(named)
    }
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};
    use wiremock::matchers::path;
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    fn member(puuid: &str, leader: bool) -> Value {
        json!({
            "puuid": puuid, "summonerIconId": 7, "isLeader": leader,
            "firstPositionPreference": "MIDDLE", "secondPositionPreference": "UNSELECTED",
        })
    }

    async fn lobby(server: &MockServer, members: &[Value]) {
        Mock::given(path("/lol-lobby/v2/lobby"))
            .respond_with(ResponseTemplate::new(200).set_body_json(
                json!({ "gameConfig": { "queueId": 440 }, "localMember": member("me", false), "members": members }),
            ))
            .mount(server)
            .await;
    }

    fn played(id: u64) -> Value {
        let line = |n: u64, champion: u32| {
            json!({
                "participantId": n, "teamId": 100, "championId": champion,
                "stats": { "win": true, "champLevel": 1, "kills": 0, "deaths": 0, "assists": 0, "totalMinionsKilled": 0, "neutralMinionsKilled": 0 },
                "timeline": { "lane": "MIDDLE", "role": "SOLO" }
            })
        };
        json!({
            "gameId": id, "gameCreation": id, "gameType": "MATCHED_GAME",
            "participants": [line(1, 103), line(2, 222)],
            "participantIdentities": [
                { "participantId": 1, "player": { "puuid": "me", "gameName": "Me", "tagLine": "EUW" } },
                { "participantId": 2, "player": { "puuid": "ana", "gameName": "Ana", "tagLine": "EUW" } }
            ]
        })
    }

    #[tokio::test]
    async fn shows_who_the_player_is_with_and_the_group_they_make() {
        let dir = tempfile::tempdir().unwrap();
        let store = groups::Store::open(groups::book_path(dir.path()));
        let parties = Parties::default();

        let alone = MockServer::start().await;
        lobby(&alone, &[member("me", true)]).await;
        let rest = Rest::new(alone.uri(), "Basic x".into()).unwrap();
        assert_eq!(parties.now(&rest, &store).await, None, "a lobby of one is no party");

        let server = MockServer::start().await;
        lobby(&server, &[member("zed", false), member("ana", true), member("me", false)]).await;
        Mock::given(path("/lol-match-history/v1/products/lol/current-summoner/matches"))
            .respond_with(
                ResponseTemplate::new(200)
                    .set_body_json(json!({ "games": { "games": [{ "gameId": 1 }, { "gameId": 2 }] } })),
            )
            .expect(1)
            .mount(&server)
            .await;
        for id in 1..=2 {
            Mock::given(path(format!("/lol-match-history/v1/games/{id}")))
                .respond_with(ResponseTemplate::new(200).set_body_json(played(id)))
                .mount(&server)
                .await;
        }
        Mock::given(path("/lol-summoner/v2/summoners/puuid/zed"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "gameName": "Zed", "tagLine": "KR" })))
            .expect(1)
            .mount(&server)
            .await;
        let rest = Rest::new(server.uri(), "Basic x".into()).unwrap();

        let party = parties.now(&rest, &store).await.unwrap();
        let shown: Vec<_> =
            party.members.iter().map(|m| (m.name.as_str(), m.riot_id.as_deref(), m.me, m.leader)).collect();
        assert_eq!(
            shown,
            [("", None, true, false), ("", None, false, true), ("Zed", Some("Zed#KR"), false, false)],
            "the player first, then the others by PUUID"
        );
        assert_eq!((party.queue_id, &party.members[0].roles), (440, &vec![Role::Middle]));
        assert_eq!(party.group, None, "never played with Zed");

        // Zed leaves: the two left have played together, and the history names the one the client did not.
        let server = MockServer::start().await;
        lobby(&server, &[member("ana", true), member("me", false)]).await;
        let rest = Rest::new(server.uri(), "Basic x".into()).unwrap();
        let party = parties.now(&rest, &store).await.unwrap();
        assert_eq!(party.members[1].riot_id.as_deref(), Some("Ana#EUW"));
        let group = party.group.unwrap();
        assert_eq!((group.key.as_str(), group.record.games, group.streak), ("ana", 2, 2));
    }
}
