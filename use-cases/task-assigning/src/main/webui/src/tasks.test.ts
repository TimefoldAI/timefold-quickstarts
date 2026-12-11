import { describe, expect, it } from "vitest";

import {
    customerCategories,
    formatClock,
    formatDuration,
    indexSchedule,
    makespan,
    mergeSchedule,
    missingSkills,
    sortUnassigned,
    type TaskAssigningInput,
    taskDuration,
    toEpochMillis,
    SCHEDULE_START,
} from "./tasks.ts";

const input: TaskAssigningInput = {
    customers: [{ id: "c1", name: "Acme" }, { id: "c2", name: "Globex" }],
    taskTypes: [
        { code: "IS", title: "Installation", baseDurationInMinutes: 30, requiredSkills: ["Wiring", "Ladder"] },
        { code: "RP", title: "Repair", baseDurationInMinutes: 20 },
    ],
    employees: [
        { id: "e1", fullName: "Ann", skills: ["Ladder", "Wiring"], customerAffinities: { c1: "HIGH" } },
        { id: "e2", fullName: "Bob", skills: ["Ladder"] },
    ],
    tasks: [
        { id: "t1", taskTypeCode: "IS", indexInTaskType: 0, customerId: "c1", minStartTimeInMinutes: 0, priority: "MINOR" },
        { id: "t2", taskTypeCode: "IS", indexInTaskType: 1, customerId: "c2", minStartTimeInMinutes: 0, priority: "MAJOR" },
        { id: "t3", taskTypeCode: "RP", indexInTaskType: 0, customerId: "c2", minStartTimeInMinutes: 60, priority: "CRITICAL" },
        { id: "t4", taskTypeCode: "RP", indexInTaskType: 1, customerId: "c1", minStartTimeInMinutes: 30, priority: "CRITICAL" },
    ],
};

describe("mergeSchedule", () => {
    it("gives every employee no tasks before a solve", () => {
        const merged = mergeSchedule(input, undefined);
        expect(merged.employees.map((employee) => employee.assignedTasks)).toEqual([[], []]);
        expect(merged.tasks).toBe(input.tasks);
    });

    it("folds each employee's solved tasks onto the input", () => {
        const merged = mergeSchedule(input, {
            employees: [{ id: "e2", assignedTasks: [{ taskId: "t2", startTimeInMinutes: 10 }] }],
        });
        expect(merged.employees[0]!.assignedTasks).toEqual([]);
        expect(merged.employees[1]).toMatchObject({ fullName: "Bob", assignedTasks: [{ taskId: "t2", startTimeInMinutes: 10 }] });
    });
});

describe("indexSchedule", () => {
    const schedule = mergeSchedule(input, {
        employees: [
            { id: "e1", assignedTasks: [{ taskId: "t1", startTimeInMinutes: 0 }] },
            { id: "e2", assignedTasks: [{ taskId: "t2", startTimeInMinutes: 5 }, { taskId: "unknown", startTimeInMinutes: 0 }] },
        ],
    });
    const index = indexSchedule(schedule);

    it("scales each task's duration by its employee's affinity with the customer", () => {
        const [t1, t2] = index.scheduled;
        expect(t1).toMatchObject({ affinity: "HIGH", start: 0, duration: 30, end: 30, missingSkills: [] });
        // Bob has no affinity with Globex: 4 × 30 minutes, and lacks Wiring.
        expect(t2).toMatchObject({ affinity: "NONE", start: 5, duration: 120, end: 125, missingSkills: ["Wiring"] });
    });

    it("skips unknown task IDs and lists the tasks nobody works on", () => {
        expect(index.scheduled).toHaveLength(2);
        expect(index.unassigned.map((task) => task.id)).toEqual(["t3", "t4"]);
        expect(makespan(index.scheduled)).toBe(125);
    });

    it("handles no schedule", () => {
        expect(indexSchedule(undefined)).toMatchObject({ scheduled: [], unassigned: [] });
        expect(makespan([])).toBeUndefined();
    });
});

describe("helpers", () => {
    it("computes durations and missing skills", () => {
        expect(taskDuration(input.taskTypes[0]!, "MEDIUM")).toBe(60);
        expect(missingSkills(input.employees[1]!, input.taskTypes[0]!)).toEqual(["Wiring"]);
        expect(missingSkills(input.employees[1]!, input.taskTypes[1]!)).toEqual([]);
    });

    it("sorts unassigned tasks by priority, then earliest start", () => {
        const taskTypes = new Map(input.taskTypes.map((taskType) => [taskType.code, taskType]));
        expect(sortUnassigned(input.tasks, taskTypes).map((task) => task.id)).toEqual(["t4", "t3", "t2", "t1"]);
    });

    it("formats minutes from the schedule start", () => {
        expect(toEpochMillis(0)).toBe(SCHEDULE_START);
        expect(formatClock(0)).toBe("08:00");
        expect(formatClock(95)).toBe("09:35");
        expect(formatClock(16 * 60 + 30)).toBe("00:30 (+1d)");
        expect(formatDuration(45)).toBe("45 min");
        expect(formatDuration(120)).toBe("2 h");
        expect(formatDuration(150)).toBe("2 h 30 min");
    });

    it("gives each customer its own palette colour", () => {
        expect([...customerCategories(input.customers).values()]).toEqual([1, 2]);
    });
});
