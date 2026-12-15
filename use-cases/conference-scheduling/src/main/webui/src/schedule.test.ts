import { describe, expect, it } from "vitest";

import {
    categoriesOf,
    compareTimeslots,
    distinctSorted,
    formatTimeslot,
    isAssigned,
    mergeSchedule,
    type ScheduleInput,
    type Talk,
    type Timeslot,
} from "./schedule.ts";

const talk = (code: string, overrides: Partial<Talk> = {}): Talk => ({
    code,
    title: `Talk ${code}`,
    talkTypeName: "Talk",
    speakerIds: ["s1"],
    themeTrackTags: ["AI"],
    sectorTags: ["Blue"],
    audienceTypes: ["Programmers"],
    audienceLevel: 1,
    ...overrides,
});

const input: ScheduleInput = {
    talkTypes: [{ name: "Talk" }],
    timeslots: [{ id: "t1", startDateTime: "2027-02-01T10:15:00Z", endDateTime: "2027-02-01T11:00:00Z" }],
    rooms: [{ id: "r1", name: "Room A" }],
    speakers: [{ id: "s1", name: "Ada" }],
    talks: [talk("T1"), talk("T2")],
};

describe("mergeSchedule", () => {
    it("returns the input as-is before the first solve", () => {
        expect(mergeSchedule(input, undefined)).toEqual(input);
    });

    it("folds each talk's assignment onto the input by code, keeping input order and details", () => {
        const merged = mergeSchedule(input, { talks: [{ code: "T2", timeslotId: "t1", roomId: "r1" }] });

        expect(merged.talks).toEqual([input.talks[0], { ...input.talks[1], timeslotId: "t1", roomId: "r1" }]);
        expect(merged.rooms).toBe(input.rooms);
    });

    it("clears an assignment the solver took away", () => {
        const assignedInput = { ...input, talks: [talk("T1", { timeslotId: "t1", roomId: "r1" })] };
        const merged = mergeSchedule(assignedInput, { talks: [{ code: "T1", timeslotId: null, roomId: null }] });

        expect(isAssigned(merged.talks[0]!)).toBe(false);
    });
});

describe("timeslots", () => {
    const early: Timeslot = { id: "a", startDateTime: "2027-02-01T09:00:00Z", endDateTime: "2027-02-01T10:00:00Z" };
    const short: Timeslot = { id: "b", startDateTime: "2027-02-01T10:00:00Z", endDateTime: "2027-02-01T10:30:00Z" };
    const long: Timeslot = { id: "c", startDateTime: "2027-02-01T10:00:00Z", endDateTime: "2027-02-01T11:00:00Z" };

    it("sort by start, then by end", () => {
        expect([long, short, early].sort(compareTimeslots).map((t) => t.id)).toEqual(["a", "b", "c"]);
    });

    it("format as weekday and local times in their own offset", () => {
        expect(formatTimeslot({ id: "x", startDateTime: "2027-02-01T10:15:00+01:00", endDateTime: "2027-02-01T11:00:00+01:00" }))
            .toBe("Monday 10:15 - 11:00");
    });
});

describe("distinctSorted", () => {
    it("dedupes and sorts strings and numbers", () => {
        expect(distinctSorted(["b", "a", "b"])).toEqual(["a", "b"]);
        expect(distinctSorted([10, 2, 2])).toEqual([2, 10]);
    });
});

describe("categoriesOf", () => {
    it("gives distinct values distinct colours, stable in sorted order", () => {
        const categories = categoriesOf(["Lab", "Talk", "Lab", "Keynote"]);

        expect([...categories]).toEqual([["Keynote", 1], ["Lab", 2], ["Talk", 3]]);
    });
});
