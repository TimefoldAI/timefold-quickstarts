import { describe, expect, it } from "vitest";

import {
    availability,
    type Employee,
    firstWeek,
    formatDate,
    formatShiftTime,
    locations,
    mergeSchedule,
    type ScheduleInput,
    scheduleOffsetSeconds,
    shiftDates,
    startOfDay,
} from "./schedule.ts";

const ann: Employee = {
    name: "Ann",
    skills: ["Nurse"],
    unavailableDates: ["2026-10-27"],
    undesiredDates: ["2026-10-28"],
    desiredDates: ["2026-10-28", "2026-10-29"],
};

const input: ScheduleInput = {
    employees: [ann],
    shifts: [
        { id: "s1", start: "2026-10-26T06:00:00Z", end: "2026-10-26T14:00:00Z", location: "ICU", requiredSkill: "Nurse" },
        { id: "s2", start: "2026-10-26T14:00:00Z", end: "2026-10-26T22:00:00Z", location: "Ambulatory care", requiredSkill: "Doctor" },
    ],
};

describe("mergeSchedule", () => {
    it("returns the input as-is before the first solve", () => {
        expect(mergeSchedule(input, undefined)).toEqual(input);
    });

    it("folds each shift's employee onto the input, keeping input order and details", () => {
        const merged = mergeSchedule(input, { shifts: [{ id: "s2", employeeName: "Ann" }] });

        expect(merged.shifts).toEqual([input.shifts[0], { ...input.shifts[1], employeeName: "Ann" }]);
        expect(merged.employees).toBe(input.employees);
    });

    it("clears an assignment the output takes away", () => {
        const assigned = { ...input, shifts: [{ ...input.shifts[0]!, employeeName: "Ann" }] };

        expect(mergeSchedule(assigned, { shifts: [{ id: "s1", employeeName: null }] }).shifts[0]!.employeeName).toBeNull();
    });
});

describe("shiftDates", () => {
    it("lists every day a night shift touches, in its start offset, with an exclusive end", () => {
        expect(shiftDates({ start: "2026-10-26T22:00:00+02:00", end: "2026-10-27T06:00:00+02:00" }))
            .toEqual(["2026-10-26", "2026-10-27"]);
        expect(shiftDates({ start: "2026-10-26T16:00:00+02:00", end: "2026-10-27T00:00:00+02:00" }))
            .toEqual(["2026-10-26"]);
    });

    it("reads the end in the start's offset", () => {
        // 22:00 UTC is midnight in +02:00, so the shift stays on one day.
        expect(shiftDates({ start: "2026-10-26T16:00:00+02:00", end: "2026-10-26T22:00:00Z" })).toEqual(["2026-10-26"]);
    });
});

describe("availability", () => {
    const on = (date: string) => ({ start: `${date}T06:00:00Z`, end: `${date}T14:00:00Z` });

    it("rates a shift by the worst day it touches", () => {
        expect(availability(on("2026-10-26"), ann)).toBe("neutral");
        expect(availability(on("2026-10-27"), ann)).toBe("unavailable");
        expect(availability(on("2026-10-28"), ann)).toBe("undesired");
        expect(availability(on("2026-10-29"), ann)).toBe("desired");
        expect(availability({ start: "2026-10-26T22:00:00Z", end: "2026-10-27T06:00:00Z" }, ann)).toBe("unavailable");
    });

    it("treats missing date lists as no preference", () => {
        expect(availability(on("2026-10-27"), { name: "Bob", skills: [] })).toBe("neutral");
    });
});

describe("time helpers", () => {
    it("reads the offset from the first shift", () => {
        expect(scheduleOffsetSeconds(input)).toBe(0);
        expect(scheduleOffsetSeconds({ employees: [], shifts: [{ ...input.shifts[0]!, start: "2026-10-26T06:00:00+02:00" }] }))
            .toBe(7200);
        expect(scheduleOffsetSeconds(undefined)).toBeUndefined();
    });

    it("starts a day at midnight in the offset", () => {
        expect(startOfDay("2026-10-26", 7200)).toBe(Date.parse("2026-10-25T22:00:00Z"));
    });

    it("opens on the first week of the schedule", () => {
        const start = Date.parse("2026-10-26T00:00:00Z");
        expect(firstWeek(input)).toEqual({ start, end: start + 7 * 86_400_000 });
        expect(firstWeek({ employees: [], shifts: [] })).toBeUndefined();
    });

    it("formats wall-clock times in the shift's own offset", () => {
        expect(formatShiftTime({ start: "2026-10-26T22:00:00+02:00", end: "2026-10-27T04:00:00Z" })).toBe("22:00 - 06:00");
        expect(formatDate("2026-10-26")).toBe("Mon 26 Oct");
    });
});

describe("locations", () => {
    it("lists distinct locations alphabetically", () => {
        expect(locations({ ...input, shifts: [...input.shifts, input.shifts[0]!] })).toEqual(["Ambulatory care", "ICU"]);
    });
});
