import { describe, expect, it } from "vitest";

import {
    addWorkdays,
    calendarWindow,
    countWorkdays,
    crewCategories,
    isAssigned,
    isPastIdealEnd,
    type Job,
    jobEndDate,
    type MaintenanceScheduleInput,
    mergeSchedule,
    tagCategories,
    toEpochMillis,
    weekendSpans,
    windowWarnings,
} from "./schedule.ts";

// 2024-03-04 is a Monday.
const job = (overrides: Partial<Job>): Job => ({
    id: "j",
    name: "Street repair",
    durationInDays: 3,
    minStartDate: "2024-03-04",
    idealEndDate: "2024-03-12",
    maxEndDate: "2024-03-15",
    tags: ["Downtown"],
    ...overrides,
});

const input: MaintenanceScheduleInput = {
    workCalendar: { id: "c", fromDate: "2024-03-04", toDate: "2024-03-18" },
    crews: [{ id: "1", name: "Alpha crew" }, { id: "2", name: "Beta crew" }],
    jobs: [job({ id: "j1" }), job({ id: "j2", name: "Bridge repair", tags: ["Uptown", "Subway"] })],
};

describe("mergeSchedule", () => {
    it("returns the input as-is before the first solve", () => {
        expect(mergeSchedule(input, undefined)).toEqual(input);
    });

    it("folds each job's crew and dates onto the input, keeping input order and details", () => {
        const merged = mergeSchedule(input, {
            jobs: [{ id: "j2", crewId: "2", startDate: "2024-03-05", endDate: "2024-03-08" }],
        });

        expect(merged.jobs).toEqual([
            input.jobs[0],
            { ...input.jobs[1], crewId: "2", startDate: "2024-03-05", endDate: "2024-03-08" },
        ]);
        expect(merged.crews).toBe(input.crews);
        expect(merged.workCalendar).toBe(input.workCalendar);
    });

    it("clears an assignment the solver undid", () => {
        const assigned = { ...input, jobs: [job({ id: "j1", crewId: "1", startDate: "2024-03-04" })] };
        const merged = mergeSchedule(assigned, { jobs: [{ id: "j1", crewId: null, startDate: null, endDate: null }] });

        expect(isAssigned(merged.jobs[0]!)).toBe(false);
    });
});

describe("workdays", () => {
    it("skips the weekend when adding workdays", () => {
        // Thursday + 3 workdays: Thu, Fri, Mon, so it ends (exclusive) on Tuesday.
        expect(addWorkdays("2024-03-07", 3)).toBe("2024-03-12");
        expect(addWorkdays("2024-03-04", 5)).toBe("2024-03-09");
    });

    it("counts the workdays of the calendar, weekends excluded", () => {
        expect(countWorkdays(input.workCalendar)).toBe(10);
        expect(countWorkdays(undefined)).toBe(0);
    });

    it("uses the solver's end date, or the earliest one the job's window allows", () => {
        expect(jobEndDate(job({ startDate: "2024-03-05", endDate: "2024-03-08" }))).toBe("2024-03-08");
        expect(jobEndDate(job({ startDate: "2024-03-07" }))).toBe("2024-03-12");
        expect(jobEndDate(job({}))).toBe("2024-03-07");
    });
});

describe("window warnings", () => {
    it("has none for a job inside its window or not assigned", () => {
        expect(windowWarnings(job({ crewId: "1", startDate: "2024-03-04" }))).toEqual([]);
        expect(windowWarnings(job({ startDate: "2001-01-01" }))).toEqual([]);
    });

    it("flags a job that starts before it is ready", () => {
        expect(windowWarnings(job({ crewId: "1", startDate: "2024-03-01" }))).toEqual(["Before ready (too early)"]);
    });

    it("flags a job that ends after its due date", () => {
        const late = job({ crewId: "1", startDate: "2024-03-14" });

        expect(jobEndDate(late)).toBe("2024-03-19");
        expect(windowWarnings(late)).toEqual(["After due (too late)"]);
        expect(isPastIdealEnd(late)).toBe(true);
    });

    it("may end exactly on the due date, which is exclusive", () => {
        expect(windowWarnings(job({ crewId: "1", startDate: "2024-03-12", endDate: "2024-03-15" }))).toEqual([]);
    });
});

describe("chart window", () => {
    it("spans the work calendar", () => {
        expect(calendarWindow(input.workCalendar)).toEqual({
            start: new Date(2024, 2, 4).getTime(),
            end: new Date(2024, 2, 18).getTime(),
        });
        expect(calendarWindow(undefined)).toBeUndefined();
    });

    it("parses an ISO date to local midnight", () => {
        expect(toEpochMillis("2024-03-04")).toBe(new Date(2024, 2, 4).getTime());
        expect(toEpochMillis(null)).toBeUndefined();
    });

    it("shades each weekend of the window", () => {
        const spans = weekendSpans(calendarWindow(input.workCalendar));

        expect(spans).toEqual([
            { start: new Date(2024, 2, 9).getTime(), end: new Date(2024, 2, 11).getTime() },
            { start: new Date(2024, 2, 16).getTime(), end: new Date(2024, 2, 18).getTime() },
        ]);
    });
});

describe("colours", () => {
    it("gives distinct tags distinct colours", () => {
        const tags = tagCategories(input.jobs);

        expect([...tags.keys()]).toEqual(["Downtown", "Subway", "Uptown"]);
        expect(new Set(tags.values()).size).toBe(3);
    });

    it("gives each crew its own colour", () => {
        const crews = crewCategories(input.crews);

        expect(crews.get("1")).not.toBe(crews.get("2"));
    });
});
