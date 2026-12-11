import { describe, expect, it } from "vitest";

import { constraintImpacts, isBroken, parseScore } from "./score.ts";

describe("parseScore", () => {
    it("splits a score into its levels, in order", () => {
        expect(parseScore("0hard/-11soft")).toEqual([
            { level: "hard", value: 0 },
            { level: "soft", value: -11 },
        ]);
        expect(parseScore("-1hard/0medium/-2.5soft").map((part) => part.value)).toEqual([-1, 0, -2.5]);
    });

    it("reads a missing score as no levels", () => {
        expect(parseScore(undefined)).toEqual([]);
    });
});

describe("constraintImpacts", () => {
    const analysis = {
        score: "-1hard/-7soft",
        constraints: [
            { id: "a", name: "Teacher time efficiency", weight: "0hard/1soft", score: "0hard/3soft", matchCount: 3 },
            { id: "b", name: "Teacher room stability", weight: "0hard/-1soft", score: "0hard/-10soft", matchCount: 10 },
            {
                id: "c",
                name: "Room conflict",
                weight: "-1hard/0soft",
                score: "-1hard/0soft",
                matches: [{ score: "-1hard/0soft", justification: { description: "Room A is double-booked." } }],
            },
            { id: "d", name: "Teacher conflict", weight: "-1hard/0soft", score: "0hard/0soft", matchCount: 0 },
        ],
    };

    it("puts broken hard constraints first, then the costliest soft ones", () => {
        expect(constraintImpacts(analysis).map((constraint) => constraint.name)).toEqual([
            "Room conflict",
            "Teacher conflict",
            "Teacher room stability",
            "Teacher time efficiency",
        ]);
    });

    it("reads each constraint's level, weight and impact from its non-zero level", () => {
        const [roomConflict, , roomStability] = constraintImpacts(analysis);

        expect(roomConflict).toMatchObject({ level: "hard", weight: -1, impact: -1, matchCount: 1 });
        expect(roomConflict!.matches).toEqual(["Room A is double-booked."]);
        expect(isBroken(roomConflict!)).toBe(true);
        expect(roomStability).toMatchObject({ level: "soft", weight: -1, impact: -10 });
        expect(isBroken(roomStability!)).toBe(false);
    });
});
