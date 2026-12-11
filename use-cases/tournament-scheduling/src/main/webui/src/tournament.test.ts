import { describe, expect, it } from "vitest";

import {
    assignmentCountRange,
    confrontationCounts,
    dayLabel,
    dayTeamCells,
    matchNumbers,
    mergeTournamentSchedule,
    teamCategories,
    teamSummaries,
    tournamentDays,
    type TournamentScheduleInput,
} from "./tournament.ts";

const input: TournamentScheduleInput = {
    teams: [
        { id: "a", name: "Alpha" },
        { id: "b", name: "Beta" },
        { id: "c", name: "Gamma" },
    ],
    unavailabilities: [{ teamId: "c", date: "2026-12-10" }],
    matches: [
        { id: "m1", date: "2026-12-08" },
        { id: "m2", date: "2026-12-08" },
        { id: "m3", date: "2026-12-09" },
        { id: "m4", date: "2026-12-09" },
    ],
};

const solved = (teamIds: (string | null)[]) =>
    mergeTournamentSchedule(input, { matches: teamIds.map((teamId, i) => ({ id: `m${i + 1}`, teamId })) });

describe("mergeTournamentSchedule", () => {
    it("returns the input as-is before the first solve", () => {
        expect(mergeTournamentSchedule(input, undefined)).toEqual(input);
    });

    it("folds each match's team onto the input, keeping input order and details", () => {
        const merged = mergeTournamentSchedule(input, { matches: [{ id: "m2", teamId: "b" }] });

        expect(merged.matches).toEqual([input.matches[0], { ...input.matches[1], teamId: "b" }, ...input.matches.slice(2)]);
        expect(merged.teams).toBe(input.teams);
    });

    it("unassigns a match the output gives no team", () => {
        const assigned = { ...input, matches: [{ ...input.matches[0]!, teamId: "a" }] };

        expect(mergeTournamentSchedule(assigned, { matches: [{ id: "m1", teamId: null }] }).matches[0]!.teamId).toBeNull();
    });

    it("defaults missing unavailabilities to none", () => {
        const { unavailabilities: _, ...withoutUnavailabilities } = input;

        expect(mergeTournamentSchedule(withoutUnavailabilities, undefined).unavailabilities).toEqual([]);
    });
});

describe("helpers", () => {
    it("numbers matches from 1 within each day", () => {
        expect([...matchNumbers(input.matches)]).toEqual([
            ["m1", 1],
            ["m2", 2],
            ["m3", 1],
            ["m4", 2],
        ]);
    });

    it("lists match and unavailability days in calendar order", () => {
        expect(tournamentDays(solved([]))).toEqual(["2026-12-08", "2026-12-09", "2026-12-10"]);
    });

    it("labels a day by weekday, day and month", () => {
        expect(dayLabel("2026-12-08")).toBe("Tue 8 Dec");
        expect(dayLabel("not a date")).toBe("not a date");
    });

    it("gives every team its own palette colour", () => {
        expect([...teamCategories(input.teams).values()]).toEqual([1, 2, 3]);
    });
});

describe("dayTeamCells and teamSummaries", () => {
    it("finds a team's matches and unavailability on a day", () => {
        const cell = dayTeamCells(solved(["a", "b", "a", "c"]));

        expect(cell("2026-12-08", "a").matches.map((m) => m.id)).toEqual(["m1"]);
        expect(cell("2026-12-10", "c")).toEqual({ matches: [], unavailable: true });
    });

    it("counts matches, clashes with unavailable days and double bookings per team", () => {
        const schedule = {
            ...solved(["a", "a", "b", null]),
            matches: [...solved(["a", "a", "b", null]).matches, { id: "m5", date: "2026-12-10", teamId: "c" }],
        };
        const summaries = teamSummaries(schedule);

        expect(summaries.map((s) => [s.team.id, s.matches, s.unavailableClashes, s.doubleBookedDays])).toEqual([
            ["a", 2, 0, 1],
            ["b", 1, 0, 0],
            ["c", 1, 1, 0],
        ]);
        expect(assignmentCountRange(summaries)).toBe(1);
        expect(assignmentCountRange([])).toBe(0);
    });
});

describe("confrontationCounts", () => {
    it("counts the days two different teams both play, in either order", () => {
        const confrontations = confrontationCounts(solved(["a", "b", "a", "b"]));

        expect(confrontations("a", "b")).toBe(2);
        expect(confrontations("b", "a")).toBe(2);
        expect(confrontations("a", "c")).toBe(0);
    });

    it("does not count a team against itself", () => {
        expect(confrontationCounts(solved(["a", "a", null, null]))("a", "a")).toBe(0);
    });
});
