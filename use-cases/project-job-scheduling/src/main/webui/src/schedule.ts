import { indexBy, VIZ_CATEGORY_COUNT, type VizCategory } from "@timefoldai/viz-core";

// The Models API contract, mirroring the DTOs in org.acme.projectjobschedule.dto.

export interface Project {
    id: string;
    /** Day number, counted from the start of the schedule, on which the project's jobs may start. */
    releaseDate: number;
    /** Days the project's critical path takes, so the shortest time it can take. */
    criticalPathDuration: number;
}

export interface Resource {
    id: string;
    /** Units available: per day when renewable, over the whole schedule when not. */
    capacity: number;
    /** The project that owns this resource, or null when every project draws from it. */
    projectId?: string | null;
    renewable: boolean;
}

export interface ResourceRequirement {
    resourceId: string;
    requirement: number;
}

export interface ExecutionMode {
    id: string;
    duration: number;
    resourceRequirements: ResourceRequirement[];
}

export type JobType = "SOURCE" | "STANDARD" | "SINK";

export interface Job {
    id: string;
    projectId: string;
    jobType: JobType;
    executionModes: ExecutionMode[];
    successorJobIds: string[];
}

export interface Allocation {
    id: string;
    jobId: string;
    executionModeId?: string | null;
    delay?: number | null;
    pinned?: boolean | null;
    // Only present once merged with an output: the day numbers that follow from the mode and delay.
    startDate?: number | null;
    endDate?: number | null;
}

export interface ProjectJobScheduleInput {
    projects: Project[];
    resources: Resource[];
    jobs: Job[];
    allocations: Allocation[];
}

export interface ProjectJobScheduleOutput {
    allocations: Pick<Allocation, "id" | "executionModeId" | "delay" | "startDate" | "endDate">[];
}

/** What every page reads: the input with the solver's decisions folded onto its allocations. */
export type ProjectJobSchedule = ProjectJobScheduleInput;

/**
 * The output only carries what the solver decided per allocation (execution mode, delay and the dates that
 * follow), not the problem itself, so it is folded back onto the input before anything is drawn. Called with no
 * output before the first solve.
 */
export function mergeSchedule(
    input: ProjectJobScheduleInput,
    output: ProjectJobScheduleOutput | undefined,
): ProjectJobSchedule {
    const solved = indexBy(output?.allocations ?? [], (allocation) => allocation.id);
    return {
        ...input,
        allocations: (input?.allocations ?? []).map((allocation) => {
            const decision = solved.get(allocation.id);
            return decision ? { ...allocation, ...decision } : allocation;
        }),
    };
}

export type ScheduledAllocation = Allocation & {
    executionModeId: string;
    delay: number;
    startDate: number;
    endDate: number;
};

/** A job only has dates once the solver has given it both an execution mode and a delay. */
export function isScheduled(allocation: Allocation): allocation is ScheduledAllocation {
    return allocation.executionModeId != null
        && allocation.delay != null
        && allocation.startDate != null
        && allocation.endDate != null;
}

/** Every execution mode of every job, by id. */
export function executionModesById(schedule: ProjectJobSchedule): Map<string, ExecutionMode> {
    return new Map(schedule.jobs.flatMap((job) => job.executionModes).map((mode) => [mode.id, mode]));
}

/** One palette colour per project, in input order, so that up to VIZ_CATEGORY_COUNT projects never share one. */
export function projectCategories(projects: Project[]): Map<string, VizCategory> {
    return new Map(projects.map((project, i) => [project.id, ((i % VIZ_CATEGORY_COUNT) + 1) as VizCategory]));
}

export const JOB_TYPE_LABEL: Record<JobType, string> = {
    SOURCE: "Source",
    STANDARD: "Standard",
    SINK: "Sink",
};

/** The capacity a resource offers, worded the way the old page did: per day when renewable, else in total. */
export function capacityLabel(resource: Resource): string {
    return `${resource.capacity}${resource.renewable ? "/day" : " total"}`;
}

export function resourceOwnerLabel(resource: Resource): string {
    return resource.projectId == null ? "Shared" : `Project ${resource.projectId}`;
}

/** A source or sink job takes no time at all, so it gets a day of width to stay visible on the timeline. */
export function visibleEndDay(allocation: ScheduledAllocation): number {
    return Math.max(allocation.endDate, allocation.startDate + 1);
}

/** The units of each renewable resource in use on each day its scheduled jobs are busy (start inclusive, end exclusive). */
export function dailyUsage(schedule: ProjectJobSchedule): Map<string, Map<number, number>> {
    const modes = executionModesById(schedule);
    const renewable = new Set(schedule.resources.filter((resource) => resource.renewable).map((resource) => resource.id));
    const usage = new Map<string, Map<number, number>>();
    for (const allocation of schedule.allocations) {
        if (!isScheduled(allocation)) continue;
        for (const { resourceId, requirement } of modes.get(allocation.executionModeId)?.resourceRequirements ?? []) {
            if (!renewable.has(resourceId)) continue;
            const days = usage.get(resourceId) ?? new Map<number, number>();
            usage.set(resourceId, days);
            for (let day = allocation.startDate; day < allocation.endDate; day++) {
                days.set(day, (days.get(day) ?? 0) + requirement);
            }
        }
    }
    return usage;
}

/**
 * How much of each resource the schedule uses: for a renewable resource the busiest day's units, for a
 * non-renewable one the units consumed over the whole schedule. As in the capacity constraints, a job consumes
 * non-renewable units as soon as it has an execution mode, and renewable ones on the days it is busy.
 */
export function resourceUsage(schedule: ProjectJobSchedule): Map<string, number> {
    const modes = executionModesById(schedule);
    const renewable = new Set(schedule.resources.filter((resource) => resource.renewable).map((resource) => resource.id));
    const usage = new Map<string, number>();
    for (const allocation of schedule.allocations) {
        const mode = allocation.executionModeId == null ? undefined : modes.get(allocation.executionModeId);
        for (const { resourceId, requirement } of mode?.resourceRequirements ?? []) {
            if (!renewable.has(resourceId)) usage.set(resourceId, (usage.get(resourceId) ?? 0) + requirement);
        }
    }
    for (const [resourceId, days] of dailyUsage(schedule)) {
        usage.set(resourceId, Math.max(0, ...days.values()));
    }
    return usage;
}

/** The days on which a renewable resource is booked past its daily capacity, in ascending order. */
export function overbookedDays(schedule: ProjectJobSchedule): Map<string, number[]> {
    const capacities = new Map(schedule.resources.map((resource) => [resource.id, resource.capacity]));
    const overbooked = new Map<string, number[]>();
    for (const [resourceId, days] of dailyUsage(schedule)) {
        const capacity = capacities.get(resourceId) ?? Infinity;
        const over = [...days].filter(([, units]) => units > capacity).map(([day]) => day).sort((a, b) => a - b);
        if (over.length > 0) overbooked.set(resourceId, over);
    }
    return overbooked;
}

/** The day the schedule ends on: the last end date of any scheduled job, or undefined before a solve. */
export function makespan(schedule: ProjectJobSchedule): number | undefined {
    const ends = schedule.allocations.filter(isScheduled).map((allocation) => allocation.endDate);
    return ends.length === 0 ? undefined : Math.max(...ends);
}

/**
 * The days by which each project ends past its release date plus critical path, as the totalProjectDelay
 * constraint counts them. A project only gets a delay once its sink job is scheduled.
 */
export function projectDelays(schedule: ProjectJobSchedule): Map<string, number> {
    const jobs = indexBy(schedule.jobs, (job) => job.id);
    const projects = indexBy(schedule.projects, (project) => project.id);
    const delays = new Map<string, number>();
    for (const allocation of schedule.allocations) {
        const job = jobs.get(allocation.jobId);
        const project = job && projects.get(job.projectId);
        if (job?.jobType !== "SINK" || !project || !isScheduled(allocation)) continue;
        delays.set(project.id, Math.max(0, allocation.endDate - project.releaseDate - project.criticalPathDuration));
    }
    return delays;
}

const DAY_MILLIS = 24 * 60 * 60 * 1000;

/** UTC midnight of the day `now` falls on: day 0 of the schedule, as the old page drew day numbers from today. */
export function scheduleOrigin(now: number = Date.now()): number {
    return Math.floor(now / DAY_MILLIS) * DAY_MILLIS;
}

/** A day number of the schedule as epoch milliseconds, counted from `origin`. */
export function dayToMillis(day: number, origin: number): number {
    return origin + day * DAY_MILLIS;
}

/** The days the timeline opens on, as the old page's window: from the day before day 0 to the day after the end. */
export function scheduleWindow(schedule: ProjectJobSchedule | undefined, origin: number): { start: number; end: number } {
    const last = (schedule && makespan(schedule)) ?? 7;
    return { start: dayToMillis(-1, origin), end: dayToMillis(last + 1, origin) };
}

export function formatDays(days: number): string {
    return `${days} ${days === 1 ? "day" : "days"}`;
}
