import { describe, expect, it } from "vitest";

import {
    attendees,
    closedSpans,
    firstDayWindow,
    formatClock,
    formatMinutes,
    hasHardIssue,
    issueLabels,
    type Meeting,
    meetingIssues,
    type MeetingScheduleInput,
    meetingSpan,
    mergeSchedule,
    roomCategories,
    scheduleBounds,
    scheduleOffsetSeconds,
} from "./meetings.ts";

const meeting = (overrides: Partial<Meeting>): Meeting => ({
    id: "m",
    topic: "Topic",
    durationInMinutes: 60,
    requiredAttendeeIds: [],
    preferredAttendeeIds: [],
    ...overrides,
});

const input: MeetingScheduleInput = {
    people: [
        { id: "P1", fullName: "Amy Cole" },
        { id: "P2", fullName: "Beth Fox" },
    ],
    rooms: [
        { id: "R1", name: "Room 1", capacity: 2 },
        { id: "R2", name: "Room 2", capacity: 1 },
    ],
    timeConfiguration: {
        granularityInMinutes: 15,
        days: [
            { startDateTime: "2026-01-06T08:00:00Z", endDateTime: "2026-01-06T18:00:00Z" },
            { startDateTime: "2026-01-05T08:00:00Z", endDateTime: "2026-01-05T18:00:00Z" },
        ],
    },
    meetings: [
        meeting({ id: "M1", requiredAttendeeIds: ["P1"], preferredAttendeeIds: ["P2"] }),
        meeting({ id: "M2", requiredAttendeeIds: ["P2"] }),
    ],
};

const at = (iso: string) => Date.parse(iso);

describe("mergeSchedule", () => {
    it("returns the input as-is before the first solve", () => {
        expect(mergeSchedule(input, undefined)).toEqual(input);
    });

    it("folds each meeting's room, start and end onto the input, keeping its details", () => {
        const merged = mergeSchedule(input, {
            meetings: [{ id: "M2", roomId: "R1", startDateTime: "2026-01-05T09:00:00Z", endDateTime: "2026-01-05T10:00:00Z" }],
        });

        expect(merged.meetings).toEqual([
            input.meetings[0],
            { ...input.meetings[1], roomId: "R1", startDateTime: "2026-01-05T09:00:00Z", endDateTime: "2026-01-05T10:00:00Z" },
        ]);
        expect(merged.people).toBe(input.people);
    });

    it("clears an assignment the solver took away", () => {
        const assigned = { ...input, meetings: [meeting({ id: "M1", roomId: "R1", startDateTime: "2026-01-05T09:00:00Z" })] };

        const merged = mergeSchedule(assigned, { meetings: [{ id: "M1", roomId: null, startDateTime: null, endDateTime: null }] });

        expect(merged.meetings[0]!.roomId).toBeNull();
        expect(merged.meetings[0]!.startDateTime).toBeNull();
    });
});

describe("meetingSpan", () => {
    it("takes the end from the output", () => {
        const span = meetingSpan({ ...meeting({}), roomId: "R1", startDateTime: "2026-01-05T09:00:00Z", endDateTime: "2026-01-05T11:00:00Z" });

        expect(span).toEqual({ start: at("2026-01-05T09:00:00Z"), end: at("2026-01-05T11:00:00Z") });
    });

    it("derives the end from the duration when the input only states the start", () => {
        const span = meetingSpan({ ...meeting({ durationInMinutes: 90 }), roomId: "R1", startDateTime: "2026-01-05T09:00:00+01:00" });

        expect(span).toEqual({ start: at("2026-01-05T08:00:00Z"), end: at("2026-01-05T09:30:00Z") });
    });
});

describe("attendees", () => {
    it("lists required attendees first and counts someone listed twice as required only", () => {
        expect(attendees(meeting({ requiredAttendeeIds: ["P1"], preferredAttendeeIds: ["P2", "P1"] }))).toEqual([
            { personId: "P1", required: true },
            { personId: "P2", required: false },
        ]);
    });
});

describe("roomCategories", () => {
    it("gives each room a palette colour by its place, wrapping after ten", () => {
        const rooms = Array.from({ length: 11 }, (_, i) => ({ id: `R${i + 1}`, name: `Room ${i + 1}`, capacity: 1 }));
        const categories = roomCategories(rooms);

        expect(categories.get("R1")).toBe(1);
        expect(categories.get("R10")).toBe(10);
        expect(categories.get("R11")).toBe(1);
    });
});

describe("meetingIssues", () => {
    const placed = (overrides: Partial<Meeting>) =>
        meeting({ roomId: "R1", startDateTime: "2026-01-05T09:00:00Z", endDateTime: "2026-01-05T10:00:00Z", ...overrides });

    it("finds no issues in meetings that do not overlap", () => {
        const issues = meetingIssues({
            ...input,
            meetings: [
                placed({ id: "A", requiredAttendeeIds: ["P1"] }),
                placed({ id: "B", requiredAttendeeIds: ["P1"], startDateTime: "2026-01-05T10:00:00Z", endDateTime: "2026-01-05T11:00:00Z" }),
            ],
        });

        expect(hasHardIssue(issues.get("A"))).toBe(false);
        expect(issueLabels(issues.get("B"))).toEqual([]);
    });

    it("flags a room double-booking and a required attendee in two places", () => {
        const issues = meetingIssues({
            ...input,
            meetings: [placed({ id: "A", requiredAttendeeIds: ["P1"] }), placed({ id: "B", requiredAttendeeIds: ["P1"] })],
        });

        expect(issues.get("A")).toEqual({ roomConflict: true, overCapacity: false, requiredConflict: true, preferredConflict: false });
        expect(hasHardIssue(issues.get("B"))).toBe(true);
    });

    it("flags an overlap involving a preferred attendee as a medium issue only", () => {
        const issues = meetingIssues({
            ...input,
            meetings: [placed({ id: "A", requiredAttendeeIds: ["P1"] }), placed({ id: "B", roomId: "R2", preferredAttendeeIds: ["P1"] })],
        });

        expect(hasHardIssue(issues.get("A"))).toBe(false);
        expect(issueLabels(issues.get("A"))).toEqual([{ label: "Attendance overlap", hard: false }]);
    });

    it("flags a room that seats fewer than attend", () => {
        const issues = meetingIssues({
            ...input,
            meetings: [placed({ id: "A", roomId: "R2", requiredAttendeeIds: ["P1"], preferredAttendeeIds: ["P2"] })],
        });

        expect(issueLabels(issues.get("A"))).toEqual([{ label: "Room too small", hard: true }]);
    });

    it("ignores unassigned meetings", () => {
        expect(meetingIssues(input).size).toBe(0);
    });
});

describe("office hours", () => {
    it("reads the offset from the office hours", () => {
        const days = [{ startDateTime: "2026-01-05T08:00:00+02:00", endDateTime: "2026-01-05T18:00:00+02:00" }];

        expect(scheduleOffsetSeconds({ ...input, timeConfiguration: { granularityInMinutes: 15, days } })).toBe(7200);
        expect(scheduleOffsetSeconds(undefined)).toBe(0);
    });

    it("opens on the earliest office day", () => {
        expect(firstDayWindow(input)).toEqual({ start: at("2026-01-05T08:00:00Z"), end: at("2026-01-05T18:00:00Z") });
        expect(firstDayWindow(undefined)).toBeUndefined();
    });

    it("bounds the chart from the first midnight to the last, stretched to a meeting outside them", () => {
        expect(scheduleBounds(input)).toEqual({ min: at("2026-01-05T00:00:00Z"), max: at("2026-01-07T00:00:00Z") });

        const late = mergeSchedule(input, {
            meetings: [{ id: "M1", roomId: "R1", startDateTime: "2026-01-07T09:00:00Z", endDateTime: "2026-01-07T10:00:00Z" }],
        });
        expect(scheduleBounds(late)!.max).toBe(at("2026-01-08T00:00:00Z"));
    });

    it("shades the nights and evenings between office hours", () => {
        const bounds = scheduleBounds(input)!;

        expect(closedSpans(input, bounds)).toEqual([
            { start: at("2026-01-05T00:00:00Z"), end: at("2026-01-05T08:00:00Z") },
            { start: at("2026-01-05T18:00:00Z"), end: at("2026-01-06T08:00:00Z") },
            { start: at("2026-01-06T18:00:00Z"), end: at("2026-01-07T00:00:00Z") },
        ]);
    });
});

describe("formatting", () => {
    it("formats a clock time in the dataset's offset", () => {
        expect(formatClock(at("2026-01-05T08:15:00Z"), 3600)).toBe("09:15");
    });

    it("formats minutes as hours and minutes", () => {
        expect(formatMinutes(45)).toBe("45 min");
        expect(formatMinutes(120)).toBe("2 h");
        expect(formatMinutes(150)).toBe("2 h 30 min");
    });
});
