import { describe, expect, it } from "vitest";

import {
    firstDayWindow,
    formatDateTime,
    formatMinutes,
    hasCleaning,
    isScheduled,
    type Job,
    jobTiming,
    mergeSchedule,
    type PackagingScheduleInput,
    type ScheduledJob,
    unassignedOperators,
    weekendSpans,
} from "./packaging.ts";

const job = (id: string, extra: Partial<Job> = {}): Job => ({
    id,
    name: `Job ${id}`,
    productId: "p1",
    durationMinutes: 120,
    minStartTime: "2026-01-05T00:00:00Z",
    idealEndTime: "2026-01-06T16:00:00Z",
    maxEndTime: "2026-01-07T16:00:00Z",
    ...extra,
});

const input: PackagingScheduleInput = {
    workCalendar: { fromDate: "2026-01-05", toDate: "2026-01-12" },
    products: [{ id: "p1", name: "Carrots", cleaningDurations: [] }],
    operators: [{ id: "o1", name: "Amy" }, { id: "o2", name: "Beth" }],
    lines: [
        { id: "l1", name: "Line 1", startDateTime: "2026-01-05T06:00:00Z", jobIds: [] },
        { id: "l2", name: "Line 2", startDateTime: "2026-01-05T06:00:00Z", jobIds: [] },
    ],
    jobs: [job("j1"), job("j2")],
};

describe("mergeSchedule", () => {
    it("returns the input as-is before the first solve", () => {
        expect(mergeSchedule(input, undefined)).toEqual(input);
    });

    it("folds line and job assignments onto the input, keeping input order and details", () => {
        const merged = mergeSchedule(input, {
            lines: [{ id: "l2", operatorId: "o1", jobIds: ["j2"] }],
            jobs: [{
                id: "j2",
                lineId: "l2",
                startCleaningDateTime: "2026-01-05T06:00:00Z",
                startProductionDateTime: "2026-01-05T06:00:00Z",
                endDateTime: "2026-01-05T08:00:00Z",
            }],
        });

        expect(merged.lines[0]).toBe(input.lines[0]);
        expect(merged.lines[1]).toEqual({ ...input.lines[1], operatorId: "o1", jobIds: ["j2"] });
        expect(merged.jobs[0]).toBe(input.jobs[0]);
        expect(merged.jobs[1]).toMatchObject({ name: "Job j2", lineId: "l2", endDateTime: "2026-01-05T08:00:00Z" });
        expect(isScheduled(merged.jobs[1]!)).toBe(true);
        expect(isScheduled(merged.jobs[0]!)).toBe(false);
        expect(merged.products).toBe(input.products);
    });
});

describe("unassignedOperators", () => {
    it("lists the operators running no line", () => {
        const schedule = { ...input, lines: [{ ...input.lines[0]!, operatorId: "o2" }, input.lines[1]!] };
        expect(unassignedOperators(schedule).map((operator) => operator.id)).toEqual(["o1"]);
    });
});

describe("jobTiming", () => {
    const scheduled = (start: string, end: string): ScheduledJob =>
        ({ ...job("j"), lineId: "l1", startProductionDateTime: start, endDateTime: end });

    it("tells on time, after the ideal end, too late and too early apart", () => {
        expect(jobTiming(scheduled("2026-01-05T06:00:00Z", "2026-01-05T08:00:00Z"))).toBe("on-time");
        expect(jobTiming(scheduled("2026-01-06T15:00:00Z", "2026-01-06T17:00:00Z"))).toBe("after-ideal-end");
        expect(jobTiming(scheduled("2026-01-07T15:00:00Z", "2026-01-07T17:00:00Z"))).toBe("too-late");
        expect(jobTiming(scheduled("2026-01-04T22:00:00Z", "2026-01-05T00:30:00Z"))).toBe("too-early");
    });
});

describe("hasCleaning", () => {
    it("is false for the first job of a line, whose cleaning is empty", () => {
        const at = "2026-01-05T06:00:00Z";
        expect(hasCleaning(job("j", { startCleaningDateTime: at, startProductionDateTime: at }))).toBe(false);
        expect(hasCleaning(job("j", { startCleaningDateTime: at, startProductionDateTime: "2026-01-05T06:30:00Z" })))
            .toBe(true);
    });
});

describe("time helpers", () => {
    it("opens on the first day of the work calendar", () => {
        expect(firstDayWindow(input)).toEqual({
            start: Date.parse("2026-01-05T00:00:00Z"),
            end: Date.parse("2026-01-06T00:00:00Z"),
        });
    });

    it("finds the weekends in a range", () => {
        // 2026-01-05 is a Monday.
        const spans = weekendSpans(Date.parse("2026-01-05T12:00:00Z"), Date.parse("2026-01-12T00:00:00Z"), 0);
        expect(spans.map((span) => new Date(span.start).toISOString().slice(0, 10))).toEqual(["2026-01-10", "2026-01-11"]);
    });

    it("formats minutes and date-times", () => {
        expect(formatMinutes(135)).toBe("2 h 15 min");
        expect(formatMinutes(120)).toBe("2 h");
        expect(formatMinutes(45)).toBe("45 min");
        expect(formatDateTime("2026-01-05T06:30:00Z", 0)).toBe("2026-01-05 06:30");
    });
});
