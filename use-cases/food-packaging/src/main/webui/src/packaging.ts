import { epochMilliOf, formatIsoDate, indexBy, timeZoneOffsetOf } from "@timefoldai/viz-core";

// The Models API contract, mirroring the DTOs in org.acme.foodpackaging.dto.

export interface WorkCalendar {
    /** First day of the schedule, ISO local date. */
    fromDate: string;
    /** Day after the last day of the schedule, ISO local date. */
    toDate: string;
}

export interface CleaningDuration {
    previousProductId: string;
    durationMinutes: number;
}

export interface Product {
    id: string;
    name: string;
    cleaningDurations: CleaningDuration[];
}

export interface Operator {
    id: string;
    name: string;
}

export interface Line {
    id: string;
    name: string;
    startDateTime: string;
    operatorId?: string | null;
    jobIds?: string[];
}

export interface Job {
    id: string;
    name: string;
    productId: string;
    durationMinutes: number;
    minStartTime: string;
    idealEndTime: string;
    maxEndTime: string;
    pinned?: boolean | null;
    // The solver's decisions, only present once merged with an output.
    lineId?: string | null;
    startCleaningDateTime?: string | null;
    startProductionDateTime?: string | null;
    endDateTime?: string | null;
}

export interface PackagingScheduleInput {
    workCalendar: WorkCalendar;
    products: Product[];
    operators: Operator[];
    lines: Line[];
    jobs: Job[];
}

export interface PackagingScheduleOutput {
    lines: Pick<Line, "id" | "operatorId" | "jobIds">[];
    jobs: Pick<Job, "id" | "lineId" | "startCleaningDateTime" | "startProductionDateTime" | "endDateTime">[];
}

/** What every page reads: the input with the solver's assignments folded onto its lines and jobs. */
export type PackagingSchedule = PackagingScheduleInput;

/**
 * The output only carries the assignments (a line's operator and job sequence, a job's line and the times that
 * follow from its place in that sequence), not the problem itself, so it is folded back onto the input before
 * anything is drawn. Called with no output before the first solve.
 */
export function mergeSchedule(
    input: PackagingScheduleInput,
    output: PackagingScheduleOutput | undefined,
): PackagingSchedule {
    const lines = indexBy(output?.lines ?? [], (line) => line.id);
    const jobs = indexBy(output?.jobs ?? [], (job) => job.id);
    return {
        ...input,
        lines: (input?.lines ?? []).map((line) => {
            const solved = lines.get(line.id);
            return solved ? { ...line, ...solved } : line;
        }),
        jobs: (input?.jobs ?? []).map((job) => {
            const solved = jobs.get(job.id);
            return solved ? { ...job, ...solved } : job;
        }),
    };
}

export type ScheduledJob = Job & { lineId: string; startProductionDateTime: string; endDateTime: string };

export function isScheduled(job: Job): job is ScheduledJob {
    return job.lineId != null && job.startProductionDateTime != null && job.endDateTime != null;
}

/** The first job of a line needs no changeover cleaning, so its cleaning span is empty. */
export function hasCleaning(job: Job): job is Job & { startCleaningDateTime: string; startProductionDateTime: string } {
    return job.startCleaningDateTime != null
        && job.startProductionDateTime != null
        && epochMilliOf(job.startCleaningDateTime) < epochMilliOf(job.startProductionDateTime);
}

/** How a scheduled job sits against its window: in time, after its ideal end, or outside its hard window. */
export type JobTiming = "on-time" | "after-ideal-end" | "too-late" | "too-early";

export function jobTiming(job: ScheduledJob): JobTiming {
    const start = epochMilliOf(job.startProductionDateTime);
    const end = epochMilliOf(job.endDateTime);
    if (end > epochMilliOf(job.maxEndTime)) return "too-late";
    if (start < epochMilliOf(job.minStartTime)) return "too-early";
    if (end > epochMilliOf(job.idealEndTime)) return "after-ideal-end";
    return "on-time";
}

export const TIMING_LABELS: Record<JobTiming, string> = {
    "on-time": "On time",
    "after-ideal-end": "After ideal end",
    "too-late": "After max end (too late)",
    "too-early": "Before min start (too early)",
};

/** The operators not running any line. */
export function unassignedOperators(schedule: PackagingSchedule): Operator[] {
    const running = new Set(schedule.lines.map((line) => line.operatorId).filter((id) => id != null));
    return schedule.operators.filter((operator) => !running.has(operator.id));
}

/** The dataset's UTC offset, taken from its first timestamp, so the chart reads in the plant's own time. */
export function scheduleOffsetSeconds(schedule: PackagingSchedule | undefined): number {
    const sample = schedule?.jobs[0]?.minStartTime ?? schedule?.lines[0]?.startDateTime;
    return (sample && timeZoneOffsetOf(sample)) || 0;
}

const DAY_MILLIS = 24 * 60 * 60 * 1000;

/** Midnight of an ISO local date at the given UTC offset, in epoch milliseconds. */
export function startOfDay(isoLocalDate: string, offsetSeconds: number): number {
    return Date.parse(`${isoLocalDate}T00:00:00Z`) - offsetSeconds * 1000;
}

/** The first day of the schedule, which the timeline opens on, as the old page did. */
export function firstDayWindow(schedule: PackagingSchedule | undefined): { start: number; end: number } | undefined {
    if (!schedule?.workCalendar) return undefined;
    const start = startOfDay(schedule.workCalendar.fromDate, scheduleOffsetSeconds(schedule));
    return Number.isFinite(start) ? { start, end: start + DAY_MILLIS } : undefined;
}

/** How far the reader can pan: the work calendar, stretched to every job's window and production time. */
export function scheduleBounds(schedule: PackagingSchedule | undefined): { min: number; max: number } | undefined {
    if (!schedule?.workCalendar) return undefined;
    const offset = scheduleOffsetSeconds(schedule);
    let min = startOfDay(schedule.workCalendar.fromDate, offset);
    let max = startOfDay(schedule.workCalendar.toDate, offset);
    for (const job of schedule.jobs) {
        for (const time of [job.minStartTime, job.maxEndTime, job.startCleaningDateTime, job.endDateTime]) {
            const millis = time ? epochMilliOf(time) : NaN;
            if (Number.isFinite(millis)) {
                min = Math.min(min, millis);
                max = Math.max(max, millis);
            }
        }
    }
    return Number.isFinite(min) && Number.isFinite(max) ? { min: min - DAY_MILLIS / 4, max: max + DAY_MILLIS / 4 } : undefined;
}

/** Every Saturday and Sunday from `min` to `max`, as [start, end) spans at the dataset's offset. */
export function weekendSpans(min: number, max: number, offsetSeconds: number): { start: number; end: number }[] {
    const offsetMillis = offsetSeconds * 1000;
    const spans: { start: number; end: number }[] = [];
    // Local midnight on or before `min`.
    let day = Math.floor((min + offsetMillis) / DAY_MILLIS) * DAY_MILLIS - offsetMillis;
    for (; day < max; day += DAY_MILLIS) {
        const weekday = new Date(day + offsetMillis).getUTCDay();
        if (weekday === 6 || weekday === 0) spans.push({ start: day, end: day + DAY_MILLIS });
    }
    return spans;
}

/** `yyyy-MM-dd HH:mm` in the dataset's offset, as the old page showed it. */
export function formatDateTime(iso: string | null | undefined, offsetSeconds?: number): string {
    return iso ? formatIsoDate(iso, offsetSeconds).slice(0, 16) : "";
}

export function formatMinutes(minutes: number): string {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return hours === 0 ? `${rest} min` : rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}
