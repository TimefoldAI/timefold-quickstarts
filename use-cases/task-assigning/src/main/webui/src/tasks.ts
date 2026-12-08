import { indexBy, VIZ_CATEGORY_COUNT, type VizCategory } from "@timefoldai/viz-core";

// The Models API contract, mirroring the DTOs in org.acme.taskassigning.dto.

export type Affinity = "NONE" | "LOW" | "MEDIUM" | "HIGH";
export type Priority = "MINOR" | "MAJOR" | "CRITICAL";

export interface Customer {
    id: string;
    name: string;
}

export interface TaskType {
    code: string;
    title: string;
    baseDurationInMinutes: number;
    requiredSkills?: string[];
}

export interface Task {
    id: string;
    taskTypeCode: string;
    indexInTaskType: number;
    customerId: string;
    /** The earliest minute the task can start, relative to the start of the schedule. */
    minStartTimeInMinutes: number;
    priority: Priority;
}

export interface AssignedTask {
    taskId: string;
    /** The minute the task starts on, relative to the start of the schedule. */
    startTimeInMinutes: number;
}

export interface Employee {
    id: string;
    fullName: string;
    skills?: string[];
    /** Keyed by customer ID; a missing customer means no affinity. */
    customerAffinities?: Record<string, Affinity>;
    taskIds?: string[];
}

export interface TaskAssigningInput {
    customers: Customer[];
    taskTypes: TaskType[];
    employees: Employee[];
    tasks: Task[];
}

export interface TaskAssigningOutput {
    employees: { id: string; assignedTasks: AssignedTask[] }[];
}

/** What every page reads: the input with each employee's solved tasks and start times folded on. */
export interface TaskSchedule extends TaskAssigningInput {
    employees: (Employee & { assignedTasks: AssignedTask[] })[];
}

/**
 * The output only carries each employee's assigned task IDs and their start times,
 * not the problem itself, so it is folded back onto the input before anything is drawn.
 * Called with no output before the first solve: then nobody has any tasks yet.
 */
export function mergeSchedule(input: TaskAssigningInput, output: TaskAssigningOutput | undefined): TaskSchedule {
    const assigned = indexBy(output?.employees ?? [], (employee) => employee.id);
    return {
        ...input,
        employees: (input?.employees ?? []).map((employee) => ({
            ...employee,
            assignedTasks: assigned.get(employee.id)?.assignedTasks ?? [],
        })),
    };
}

// =====================================================================================
// Time
// =====================================================================================

/**
 * Task times are minutes from the start of the schedule, not real dates, so the
 * timeline is anchored on a fixed, arbitrary instant (as the old page was): two
 * renders of the same schedule are then identical. Shown in UTC.
 */
export const SCHEDULE_START = Date.UTC(2024, 0, 1, 8, 0, 0);

export const MINUTE_MILLIS = 60_000;
export const HOUR_MILLIS = 60 * MINUTE_MILLIS;

export function toEpochMillis(minutes: number): number {
    return SCHEDULE_START + minutes * MINUTE_MILLIS;
}

/** Minutes from the start of the schedule as a clock time, e.g. 90 is "09:30", with "(+1d)" once past midnight. */
export function formatClock(minutes: number): string {
    const date = new Date(toEpochMillis(minutes));
    const time = `${String(date.getUTCHours()).padStart(2, "0")}:${String(date.getUTCMinutes()).padStart(2, "0")}`;
    const days = Math.floor((toEpochMillis(minutes) - Date.UTC(2024, 0, 1)) / (24 * HOUR_MILLIS));
    return days > 0 ? `${time} (+${days}d)` : time;
}

/** A duration in minutes, e.g. "45 min", "2 h" or "2 h 30 min". */
export function formatDuration(minutes: number): string {
    if (minutes < 60) {
        return `${minutes} min`;
    }
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

// =====================================================================================
// Rules, as the Java domain has them
// =====================================================================================

/** How much longer a task takes when its employee knows the customer less well (Affinity.java). */
export const AFFINITY_DURATION_MULTIPLIER: Record<Affinity, number> = { NONE: 4, LOW: 3, MEDIUM: 2, HIGH: 1 };

export const AFFINITY_LABELS: Record<Affinity, string> = {
    NONE: "No affinity",
    LOW: "Low affinity",
    MEDIUM: "Medium affinity",
    HIGH: "High affinity",
};

export const PRIORITY_LABELS: Record<Priority, string> = { CRITICAL: "Critical", MAJOR: "Major", MINOR: "Minor" };

/** Most urgent first. */
export const PRIORITY_ORDER: Priority[] = ["CRITICAL", "MAJOR", "MINOR"];

export function affinityOf(employee: Employee, customerId: string): Affinity {
    return employee.customerAffinities?.[customerId] ?? "NONE";
}

export function taskDuration(taskType: TaskType, affinity: Affinity): number {
    return taskType.baseDurationInMinutes * AFFINITY_DURATION_MULTIPLIER[affinity];
}

/** The skills a task's type requires that the employee lacks, alphabetically. */
export function missingSkills(employee: Employee, taskType: TaskType): string[] {
    const skills = new Set(employee.skills ?? []);
    return (taskType.requiredSkills ?? []).filter((skill) => !skills.has(skill)).sort();
}

export function taskName(task: Task, taskType: TaskType | undefined): string {
    return `${taskType?.title ?? task.taskTypeCode}-${task.indexInTaskType}`;
}

// =====================================================================================
// Derived views
// =====================================================================================

/** A task on an employee's row, with everything needed to draw and explain it. */
export interface ScheduledTask {
    task: Task;
    taskType: TaskType;
    customer: Customer | undefined;
    employee: Employee;
    affinity: Affinity;
    start: number;
    duration: number;
    end: number;
    missingSkills: string[];
}

export interface ScheduleIndex {
    taskTypes: Map<string, TaskType>;
    customers: Map<string, Customer>;
    scheduled: ScheduledTask[];
    unassigned: Task[];
}

export function indexSchedule(schedule: TaskSchedule | undefined): ScheduleIndex {
    const taskTypes = indexBy(schedule?.taskTypes ?? [], (taskType) => taskType.code);
    const customers = indexBy(schedule?.customers ?? [], (customer) => customer.id);
    const tasks = indexBy(schedule?.tasks ?? [], (task) => task.id);
    const scheduled: ScheduledTask[] = [];
    for (const employee of schedule?.employees ?? []) {
        for (const assignedTask of employee.assignedTasks) {
            const task = tasks.get(assignedTask.taskId);
            const taskType = task && taskTypes.get(task.taskTypeCode);
            if (!task || !taskType) continue;
            const affinity = affinityOf(employee, task.customerId);
            const duration = taskDuration(taskType, affinity);
            scheduled.push({
                task,
                taskType,
                customer: customers.get(task.customerId),
                employee,
                affinity,
                start: assignedTask.startTimeInMinutes,
                duration,
                end: assignedTask.startTimeInMinutes + duration,
                missingSkills: missingSkills(employee, taskType),
            });
        }
    }
    const assignedIds = new Set(scheduled.map((entry) => entry.task.id));
    const unassigned = (schedule?.tasks ?? []).filter((task) => !assignedIds.has(task.id));
    return { taskTypes, customers, scheduled, unassigned };
}

/** The minute the last employee finishes their last task, or undefined when nothing is assigned. */
export function makespan(scheduled: ScheduledTask[]): number | undefined {
    return scheduled.length === 0 ? undefined : Math.max(...scheduled.map((entry) => entry.end));
}

/** Unassigned tasks, most urgent first, then by earliest start and name. */
export function sortUnassigned(tasks: Task[], taskTypes: Map<string, TaskType>): Task[] {
    return tasks.toSorted((a, b) =>
        PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority)
        || a.minStartTimeInMinutes - b.minStartTimeInMinutes
        || taskName(a, taskTypes.get(a.taskTypeCode)).localeCompare(taskName(b, taskTypes.get(b.taskTypeCode))));
}

/** One palette colour per customer, in input order, wrapping once the palette runs out. */
export function customerCategories(customers: Customer[]): Map<string, VizCategory> {
    return new Map(customers.map((customer, i) => [customer.id, ((i % VIZ_CATEGORY_COUNT) + 1) as VizCategory]));
}

export const categoryColor = (category: VizCategory | undefined) =>
    category === undefined ? "var(--viz-text-muted)" : `var(--viz-cat-${category})`;
