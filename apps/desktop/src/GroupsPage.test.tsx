import { render, waitFor } from "@solidjs/testing-library";
import { mockIPC } from "@tauri-apps/api/mocks";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { GroupsPage } from "./GroupsPage";
import { catalog } from "./testing/fixtures";
import type { Groups } from "./types";

const found = (name: string | null): Groups => ({
  groups: [
    {
      key: "mako",
      name,
      members: [
        { name: "Me", riot_id: "Me#EUW", me: true, role: "MIDDLE", champions: [{ champion: 103, games: 5, wins: 3 }] },
        { name: "Mako", riot_id: "Mako#EUW", me: false, role: "TOP", champions: [{ champion: 62, games: 4, wins: 3 }] },
      ],
      record: { games: 5, wins: 3 },
      lineups: [{ picks: [103, 62], games: 3, wins: 2 }],
      last_played: 0,
      streak: 2,
    },
  ],
  alone: { games: 10, wins: 4 },
});

/** Each player of a group as their card reads: the lane, the name, and what they play with its won–lost. */
const players = (card: HTMLElement) =>
  [...card.querySelectorAll(".member")].map((m) =>
    [".lane", ".player", ".plays"].map((part) => m.querySelector(part)?.textContent?.trim() ?? ""),
  );

describe("GroupsPage", () => {
  it("shows each group's record, run and its players side by side over what they play, and names it", async () => {
    const user = userEvent.setup();
    let name: string | null = null;
    mockIPC((cmd, args) => {
      if (cmd === "groups") return found(name);
      if (cmd === "name_group") {
        expect(args).toEqual({ key: "mako", name: "Thursdays" });
        name = "Thursdays";
        return null;
      }
      throw new Error(`unexpected ${cmd}`);
    });
    const { getByRole, getByText, getByLabelText } = render(() => <GroupsPage catalog={catalog} />);
    const card = await waitFor(() => getByRole("region", { name: "With Mako" }));
    expect(getByText("On your own: 10 games, 40% won.")).toBeTruthy();
    expect(card.querySelector(".record")?.textContent).toBe("60%5 games · 3 won · 2 lost2 wins in a row");
    expect(players(card)).toEqual([
      ["Mid", "You", "Ahri3–2"],
      ["Top", "Mako", "Wukong3–1"],
    ]);
    expect([...card.querySelectorAll(".face img")].map((i) => i.getAttribute("src")?.split("/").pop())).toEqual([
      "Ahri_0.jpg",
      "MonkeyKing_0.jpg",
    ]);

    expect(card.querySelector(".lineups")?.textContent).toBe("Played more than once2–1Ahri, Wukong");
    expect(card.querySelector(".plays .tag")).toBeNull();

    await user.click(getByRole("button", { name: "Name it" }));
    await user.type(getByLabelText("Group name"), "Thursdays");
    await user.click(getByRole("button", { name: "Save" }));
    await waitFor(() => getByRole("region", { name: "Thursdays" }));
    expect(getByRole("button", { name: "Rename" })).toBeTruthy();
  });

  it("says so when a name cannot be saved, and keeps the name that stands", async () => {
    const user = userEvent.setup();
    mockIPC((cmd) => {
      if (cmd === "groups") return found("Thursdays");
      throw new Error("disk full");
    });
    const { getByRole, getByLabelText, findByRole } = render(() => <GroupsPage catalog={catalog} />);
    await user.click(await findByRole("button", { name: "Rename" }));
    const field = getByLabelText("Group name") as HTMLInputElement;
    await waitFor(() => expect(document.activeElement).toBe(field));
    await user.clear(field);
    await user.type(field, "Fridays{Enter}");
    expect((await findByRole("alert")).textContent).toBe("Could not save the group's name.");
    expect(getByRole("region", { name: "Thursdays" })).toBeTruthy();
  });

  it("stands in plainly for a member without a name or a role and a champion it does not know", async () => {
    const bare = found(null);
    const group = bare.groups[0];
    if (!group) throw new Error("no group");
    group.members = [
      { name: "", riot_id: null, me: false, role: null, champions: [{ champion: 9999, games: 4, wins: 1 }] },
      { name: "Mako", riot_id: null, me: false, role: "TOP", champions: [] },
    ];
    group.lineups = [{ picks: [9999, 62], games: 3, wins: 1 }];
    group.streak = 0;
    mockIPC(() => bare);
    const { findByRole, container } = render(() => <GroupsPage catalog={catalog} />);
    expect(players(await findByRole("region"))).toEqual([
      ["", "A player", "#99991–3"],
      ["Top", "Mako", ""],
    ]);
    expect(container.querySelector(".face img")).toBeNull();
    expect(container.textContent).toContain("1–2#9999, Wukong");
  });

  it("opens a member's profile from their name, and leaves a player without a Riot ID as a name", async () => {
    const group = found(null);
    const mates = group.groups[0]?.members ?? [];
    mates.push({ name: "Ghost", riot_id: null, me: false, role: null, champions: [] });
    mockIPC((cmd) => {
      if (cmd === "groups") return group;
      throw new Error(`unexpected ${cmd}`);
    });
    const opened: string[] = [];
    const { findByRole, queryByRole } = render(() => (
      <GroupsPage catalog={catalog} onOpenPlayer={(id) => opened.push(id)} />
    ));
    (await findByRole("button", { name: "Mako" })).click();
    (await findByRole("button", { name: "You" })).click();
    expect(opened).toEqual(["Mako#EUW", "Me#EUW"]);
    expect(queryByRole("button", { name: "Ghost" })).toBeNull();
  });

  it("marks a member's best champion among the ones they play", async () => {
    const group = found(null);
    group.groups[0]?.members[1]?.champions.push({ champion: 103, games: 5, wins: 5 });
    mockIPC(() => group);
    const { findByRole } = render(() => <GroupsPage catalog={catalog} />);
    const card = await findByRole("region");
    expect([...card.querySelectorAll(".plays li")].map((li) => li.textContent)).toEqual([
      "Ahri3–2",
      "Wukong3–1",
      "AhriBest5–0",
    ]);
  });

  it("shows no groups when the match history cannot be read", async () => {
    mockIPC(() => Promise.reject(new Error("client closed")));
    const { findByText, container } = render(() => <GroupsPage catalog={catalog} />);
    expect(await findByText("No groups yet")).toBeTruthy();
    expect(container.textContent).not.toContain("client closed");
  });

  it("says when there are no groups", async () => {
    mockIPC(() => ({ groups: [], alone: { games: 0, wins: 0 } }));
    const { findByText } = render(() => <GroupsPage catalog={catalog} />);
    expect(await findByText("No groups yet")).toBeTruthy();
  });
});
