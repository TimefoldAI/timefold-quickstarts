import { describe, expect, it } from "vitest";

import {
    type Allocation,
    capacityLabel,
    dayToMillis,
    formatDays,
    isScheduled,
    makespan,
    mergeSchedule,
    overbookedDays,
    projectCategories,
    projectDelays,
    type ProjectJobScheduleInput,
    resourceOwnerLabel,
    resourceUsage,
    type ScheduledAllocation,
    scheduleOrigin,
    scheduleWindow,
    visibleEndDay,
} from "./schedule.ts";

const DAY = 24 * 60 * 60 * 1000;

const input: ProjectJobScheduleInput = {
    projects: [
        { id: "0", releaseDate: 0, criticalPathDuration: 5 },
        { id: "1", releaseDate: 2, criticalPathDuration: 4 },
    ],
    resources: [
        { id: "r1", capacity: 3, projectId: null, renewable: true },
        { id: "r2", capacity: 5, projectId: "0", renewable: false },
    ],
    jobs: [
        { id: "j0", projectId: "0", jobType: "SOURCE", executionModes: [{ id: "m0", duration: 0, resourceRequirements: [] }], successorJobIds: ["j1"] },
        {
            id: "j1",
            projectId: "0",
            jobType: "STANDARD",
            executionModes: [
                { id: "m1a", duration: 3, resourceRequirements: [{ resourceId: "r1", requirement: 2 }, { resourceId: "r2", requirement: 4 }] },
                { id: "m1b", duration: 2, resourceRequirements: [{ resourceId: "r1", requirement: 3 }] },
            ],
            successorJobIds: ["j9"],
        },
        { id: "j2", projectId: "1", jobType: "STANDARD", executionModes: [{ id: "m2", duration: 2, resourceRequirements: [{ resourceId: "r1", requirement: 2 }, { resourceId: "r2", requirement: 3 }] }], successorJobIds: [] },
        { id: "j9", projectId: "0", jobType: "SINK", executionModes: [{ id: "m9", duration: 0, resourceRequirements: [] }], successorJobIds: [] },
    ],
    allocations: [
        { id: "a0", jobId: "j0", executionModeId: "m0", delay: 0, pinned: true },
        { id: "a1", jobId: "j1" },
        { id: "a2", jobId: "j2" },
        { id: "a9", jobId: "j9", executionModeId: "m9", delay: 0 },
    ],
};

const scheduled = (allocation: Allocation, extra: Partial<Allocation>): Allocation => ({ ...allocation, ...extra });

describe("mergeSchedule", () => {
    it("returns the input as-is before the first solve", () => {
        expect(mergeSchedule(input, undefined)).toEqual(input);
    });

    it("folds the solver's decisions onto the allocations, keeping input order and details", () => {
        const merged = mergeSchedule(input, {
            allocations: [{ id: "a1", executionModeId: "m1b", delay: 1, startDate: 1, endDate: 3 }],
        });
        expect(merged.jobs).toBe(input.jobs);
        expect(merged.allocations[0]).toBe(input.allocations[0]);
        expect(merged.allocations[1]).toEqual({ id: "a1", jobId: "j1", executionModeId: "m1b", delay: 1, startDate: 1, endDate: 3 });
        expect(merged.allocations.map((allocation) => allocation.id)).toEqual(["a0", "a1", "a2", "a9"]);
    });

    it("tolerates an input without allocations", () => {
        expect(mergeSchedule({ ...input, allocations: undefined as unknown as Allocation[] }, undefined).allocations).toEqual([]);
    });
});

describe("isScheduled", () => {
    it("needs a mode, a delay and both dates", () => {
        expect(isScheduled(input.allocations[0]!)).toBe(false);
        expect(isScheduled(scheduled(input.allocations[0]!, { startDate: 0, endDate: 0 }))).toBe(true);
        expect(isScheduled(scheduled(input.allocations[1]!, { executionModeId: "m1a", startDate: 0, endDate: 3 }))).toBe(false);
    });
});

describe("resource usage", () => {
    const solved = mergeSchedule(input, {
        allocations: [
            { id: "a0", executionModeId: "m0", delay: 0, startDate: 0, endDate: 0 },
            { id: "a1", executionModeId: "m1a", delay: 0, startDate: 0, endDate: 3 },
            { id: "a2", executionModeId: "m2", delay: 0, startDate: 2, endDate: 4 },
            { id: "a9", executionModeId: "m9", delay: 0, startDate: 3, endDate: 3 },
        ],
    });

    it("takes the busiest day of a renewable resource and the total of a non-renewable one", () => {
        expect(resourceUsage(solved)).toEqual(new Map([["r1", 4], ["r2", 7]]));
    });

    it("lists the days a renewable resource is booked past its capacity", () => {
        expect(overbookedDays(solved)).toEqual(new Map([["r1", [2]]]));
    });

    it("counts non-renewable units as soon as a mode is picked, even without dates", () => {
        const partial = mergeSchedule(input, { allocations: [{ id: "a2", executionModeId: "m2", delay: null, startDate: null, endDate: null }] });
        expect(resourceUsage(partial)).toEqual(new Map([["r2", 3]]));
        expect(overbookedDays(partial).size).toBe(0);
    });

    it("works out the makespan and the delay of each project with a scheduled sink", () => {
        expect(makespan(solved)).toBe(4);
        expect(makespan(input)).toBeUndefined();
        // Project 0 ends on day 3, within its release (0) plus critical path (5); project 1 has no sink.
        expect(projectDelays(solved)).toEqual(new Map([["0", 0]]));
        const late = mergeSchedule(input, { allocations: [{ id: "a9", executionModeId: "m9", delay: 4, startDate: 8, endDate: 8 }] });
        expect(projectDelays(late)).toEqual(new Map([["0", 3]]));
    });
});

describe("helpers", () => {
    it("gives every project its own palette colour", () => {
        expect(projectCategories(input.projects)).toEqual(new Map([["0", 1], ["1", 2]]));
    });

    it("labels resources as the old page did", () => {
        expect(capacityLabel(input.resources[0]!)).toBe("3/day");
        expect(capacityLabel(input.resources[1]!)).toBe("5 total");
        expect(resourceOwnerLabel(input.resources[0]!)).toBe("Shared");
        expect(resourceOwnerLabel(input.resources[1]!)).toBe("Project 0");
    });

    it("gives a zero-duration job a day of width", () => {
        const milestone = { id: "a", jobId: "j", executionModeId: "m", delay: 0, startDate: 4, endDate: 4 } as ScheduledAllocation;
        expect(visibleEndDay(milestone)).toBe(5);
        expect(visibleEndDay({ ...milestone, endDate: 7 })).toBe(7);
    });

    it("counts days from UTC midnight of today", () => {
        const origin = scheduleOrigin(Date.UTC(2026, 0, 5, 15, 30));
        expect(origin).toBe(Date.UTC(2026, 0, 5));
        expect(dayToMillis(3, origin)).toBe(Date.UTC(2026, 0, 8));
        expect(scheduleWindow(undefined, origin)).toEqual({ start: origin - DAY, end: origin + 8 * DAY });
    });

    it("formats days", () => {
        expect(formatDays(1)).toBe("1 day");
        expect(formatDays(0)).toBe("0 days");
    });
});
