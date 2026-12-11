import { indexBy, VIZ_CATEGORY_COUNT, type VizCategory } from "@timefoldai/viz-core";

// The Models API contract, mirroring the DTOs in org.acme.maintenancescheduling.dto.

export interface WorkCalendar {
    id: string;
    /** ISO local date, first day of the planning window (inclusive). */
    fromDate: string;
    /** ISO local date, day after the last day of the planning window (exclusive). */
    toDate: string;
}

export interface Crew {
    id: string;
    name: string;
}

export interface Job {
    id: string;
    name: string;
    durationInDays: number;
    /** ISO local date, first day the job may start on (inclusive). */
    minStartDate: string;
    /** ISO local date, day by which the job must be finished (exclusive). */
    maxEndDate: string;
    /** ISO local date, day the job ideally finishes on (exclusive). */
    idealEndDate: string;
    tags?: string[];
    crewId?: string | null;
    startDate?: string | null;
    /** Only in the output: the day the job ends on (exclusive). */
    endDate?: string | null;
}

export interface MaintenanceScheduleInput {
    workCalendar: WorkCalendar;
    crews: Crew[];
    jobs: Job[];
}

export interface MaintenanceScheduleOutput {
    jobs: Pick<Job, "id" | "crewId" | "startDate" | "endDate">[];
}

/** What every page reads: the input with the solver's assignments folded onto its jobs. */
export type MaintenanceSchedule = MaintenanceScheduleInput;

/**
 * The output only carries each job's crew and dates, not the problem itself, so it
 * is folded back onto the input before anything is drawn. Called with no output
 * before the first solve.
 */
export function mergeSchedule(
    input: MaintenanceScheduleInput,
    output: MaintenanceScheduleOutput | undefined,
): MaintenanceSchedule {
    const assignments = indexBy(output?.jobs ?? [], (job) => job.id);
    return {
        ...input,
        jobs: (input?.jobs ?? []).map((job) => {
            const assignment = assignments.get(job.id);
            return assignment
                ? { ...job, crewId: assignment.crewId, startDate: assignment.startDate, endDate: assignment.endDate }
                : job;
        }),
    };
}

export function isAssigned(job: Job): boolean {
    return job.crewId != null && job.startDate != null;
}

// =====================================================================================
// Dates
// =====================================================================================

export const DAY_MILLIS = 86_400_000;

function parseDate(value: string | null | undefined): Date | undefined {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
    if (!match) return undefined;
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function formatDate(date: Date): string {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const isWeekend = (date: Date) => date.getDay() === 0 || date.getDay() === 6;

/** Local midnight of an ISO date, so a day on the chart is a calendar day. */
export function toEpochMillis(value: string | null | undefined): number | undefined {
    return parseDate(value)?.getTime();
}

/**
 * Mirrors Job.calculateEndDate(): a job only progresses on workdays, so its end
 * date (exclusive) is reached by adding `workdays` non-weekend days to its start.
 */
export function addWorkdays(isoDate: string, workdays: number): string {
    const date = parseDate(isoDate);
    if (!date) return isoDate;
    let added = 0;
    while (added < workdays) {
        if (!isWeekend(date)) added++;
        date.setDate(date.getDate() + 1);
    }
    return formatDate(date);
}

/** Mirrors MaintenanceSchedule.createStartDateList(): the non-weekend days inside the work calendar. */
export function countWorkdays(workCalendar: WorkCalendar | undefined): number {
    const date = parseDate(workCalendar?.fromDate);
    const to = parseDate(workCalendar?.toDate);
    if (!date || !to) return 0;
    let workdays = 0;
    while (date < to) {
        if (!isWeekend(date)) workdays++;
        date.setDate(date.getDate() + 1);
    }
    return workdays;
}

/**
 * The solver reports every scheduled job's end date; a job that is not scheduled
 * yet has none, so fall back to the earliest end its own window allows.
 */
export function jobEndDate(job: Job): string {
    if (job.endDate != null) return job.endDate;
    return addWorkdays(job.startDate ?? job.minStartDate, job.durationInDays);
}

/** An assigned job that starts before it is ready. */
export function isTooEarly(job: Job): boolean {
    return isAssigned(job) && job.startDate! < job.minStartDate;
}

/** An assigned job that ends after its due date. */
export function isTooLate(job: Job): boolean {
    return isAssigned(job) && job.maxEndDate < jobEndDate(job);
}

/** An assigned job that ends after its ideal end date (what the "Overdue jobs" metric counts). */
export function isPastIdealEnd(job: Job): boolean {
    return isAssigned(job) && job.idealEndDate < jobEndDate(job);
}

/** The warnings the old page put on a job that is scheduled outside its window. */
export function windowWarnings(job: Job): string[] {
    const warnings: string[] = [];
    if (isTooEarly(job)) warnings.push("Before ready (too early)");
    if (isTooLate(job)) warnings.push("After due (too late)");
    return warnings;
}

/** The work calendar as a chart window. */
export function calendarWindow(workCalendar: WorkCalendar | undefined): { start: number; end: number } | undefined {
    const start = toEpochMillis(workCalendar?.fromDate);
    const end = toEpochMillis(workCalendar?.toDate);
    return start !== undefined && end !== undefined && end > start ? { start, end } : undefined;
}

/** Each Saturday-to-Monday span that overlaps the window, for the weekend shading the old page had. */
export function weekendSpans(window: { start: number; end: number } | undefined): { start: number; end: number }[] {
    if (!window) return [];
    const spans: { start: number; end: number }[] = [];
    const day = new Date(window.start);
    // Back up to the Saturday at or before the window start.
    day.setDate(day.getDate() - ((day.getDay() + 1) % 7));
    while (day.getTime() < window.end) {
        const start = day.getTime();
        day.setDate(day.getDate() + 2);
        if (day.getTime() > window.start) spans.push({ start, end: day.getTime() });
        day.setDate(day.getDate() + 5);
    }
    return spans;
}

export function formatWorkdays(workdays: number): string {
    return `${workdays} ${workdays === 1 ? "workday" : "workdays"}`;
}

// =====================================================================================
// Colours
// =====================================================================================

/** One palette colour per distinct value, in alphabetical order, wrapping once the palette runs out. */
function categories(values: Iterable<string>): Map<string, VizCategory> {
    const sorted = [...new Set(values)].sort();
    return new Map(sorted.map((value, i) => [value, ((i % VIZ_CATEGORY_COUNT) + 1) as VizCategory]));
}

/** A colour per tag, so jobs that must not overlap (same tag) read as the same colour. */
export function tagCategories(jobs: Job[]): Map<string, VizCategory> {
    return categories(jobs.flatMap((job) => job.tags ?? []));
}

/** A colour per crew, in input order. */
export function crewCategories(crews: Crew[]): Map<string, VizCategory> {
    return new Map(crews.map((crew, i) => [crew.id, ((i % VIZ_CATEGORY_COUNT) + 1) as VizCategory]));
}

export const categoryColor = (category: VizCategory | undefined) =>
    category === undefined ? "var(--viz-text-muted)" : `var(--viz-cat-${category})`;
