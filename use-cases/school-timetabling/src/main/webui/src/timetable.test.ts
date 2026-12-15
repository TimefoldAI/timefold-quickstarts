import { describe, expect, it } from "vitest";

import { mergeTimetable, subjectCategories, type TimetableInput } from "./timetable.ts";

const input: TimetableInput = {
    timeslots: [{ id: "t1", dayOfWeek: "MONDAY", startTime: "08:30:00", endTime: "09:30:00" }],
    rooms: [{ id: "r1", name: "Room A" }],
    lessons: [
        { id: "l1", subject: "Math", teacher: "A. Turing", studentGroup: "9th grade" },
        { id: "l2", subject: "Physics", teacher: "M. Curie", studentGroup: "9th grade" },
    ],
};

describe("mergeTimetable", () => {
    it("returns the input as-is before the first solve", () => {
        expect(mergeTimetable(input, undefined)).toEqual(input);
    });

    it("folds each lesson's assignment onto the input, keeping input order and details", () => {
        const merged = mergeTimetable(input, { lessons: [{ id: "l2", timeslotId: "t1", roomId: "r1" }] });

        expect(merged.lessons).toEqual([
            input.lessons[0],
            { ...input.lessons[1], timeslotId: "t1", roomId: "r1" },
        ]);
        expect(merged.rooms).toBe(input.rooms);
    });
});

describe("subjectCategories", () => {
    it("gives distinct subjects distinct colours", () => {
        const categories = subjectCategories(input.lessons);

        expect(categories.get("Math")).not.toBe(categories.get("Physics"));
    });
});
