import { describe, expect, it } from "vitest";

import {
    classicsOffPeak,
    fixturesByRoundAndTeam,
    type LeagueScheduleInput,
    MATCH_CATEGORIES,
    matchCategory,
    mergeLeagueSchedule,
    roundLabel,
} from "./league.ts";

const input: LeagueScheduleInput = {
    rounds: [
        { index: 0, weekendOrHoliday: false },
        { index: 1, weekendOrHoliday: true },
    ],
    teams: [
        { id: "a", name: "Alpha", distanceToTeam: { b: 10 } },
        { id: "b", name: "Beta", distanceToTeam: { a: 10 } },
    ],
    matches: [
        { id: "a-b", homeTeamId: "a", awayTeamId: "b", classicMatch: false },
        { id: "b-a", homeTeamId: "b", awayTeamId: "a", classicMatch: true },
    ],
};

describe("mergeLeagueSchedule", () => {
    it("returns the input as-is before the first solve", () => {
        expect(mergeLeagueSchedule(input, undefined)).toEqual(input);
    });

    it("folds each match's round onto the input, keeping input order and details", () => {
        const merged = mergeLeagueSchedule(input, { matches: [{ id: "b-a", roundIndex: 1 }] });

        expect(merged.matches).toEqual([input.matches[0], { ...input.matches[1], roundIndex: 1 }]);
        expect(merged.teams).toBe(input.teams);
    });

    it("unassigns a match the output puts in no round", () => {
        const assigned = { ...input, matches: [{ ...input.matches[0]!, roundIndex: 0 }] };

        expect(mergeLeagueSchedule(assigned, { matches: [{ id: "a-b", roundIndex: null }] }).matches[0]!.roundIndex)
            .toBeNull();
    });
});

describe("fixturesByRoundAndTeam", () => {
    it("shows an assigned match on both teams' rows, each against the other", () => {
        const fixtures = fixturesByRoundAndTeam([{ ...input.matches[0]!, roundIndex: 0 }, input.matches[1]!]);

        expect(fixtures.get(0)?.get("a")).toEqual([
            { match: expect.objectContaining({ id: "a-b" }), opponentId: "b", atHome: true },
        ]);
        expect(fixtures.get(0)?.get("b")).toEqual([
            { match: expect.objectContaining({ id: "a-b" }), opponentId: "a", atHome: false },
        ]);
        expect(fixtures.has(1)).toBe(false);
    });

    it("keeps every fixture when a team plays twice in one round", () => {
        const fixtures = fixturesByRoundAndTeam(input.matches.map((match) => ({ ...match, roundIndex: 0 })));

        expect(fixtures.get(0)?.get("a")).toHaveLength(2);
    });
});

describe("classicsOffPeak", () => {
    it("counts only assigned classics outside weekend and holiday rounds", () => {
        const onWeekday = mergeLeagueSchedule(input, { matches: [{ id: "b-a", roundIndex: 0 }] });
        const onWeekend = mergeLeagueSchedule(input, { matches: [{ id: "b-a", roundIndex: 1 }] });

        expect(classicsOffPeak(onWeekday).map((match) => match.id)).toEqual(["b-a"]);
        expect(classicsOffPeak(onWeekend)).toEqual([]);
        expect(classicsOffPeak(input)).toEqual([]);
    });
});

describe("helpers", () => {
    it("tints classics differently from regular matches", () => {
        expect(matchCategory(input.matches[1]!)).toBe(MATCH_CATEGORIES.classic);
        expect(matchCategory(input.matches[0]!)).not.toBe(MATCH_CATEGORIES.classic);
    });

    it("counts rounds from 1 for people", () => {
        expect(roundLabel(0)).toBe("Round 1");
    });
});
