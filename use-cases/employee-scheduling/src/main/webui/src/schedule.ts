import { DateTimeFormatter, LocalDate, OffsetDateTime, ZoneOffset } from "@js-joda/core";
import { indexBy } from "@timefoldai/viz-core";
import type { TimelineItemTint } from "@timefoldai/viz-react";

// The Models API contract, mirroring the DTOs in org.acme.employeescheduling.dto.

export interface Employee {
    name: string;
    skills: string[];
    /** ISO calendar days, in the offset of the shifts they are compared to. */
    unavailableDates?: string[];
    undesiredDates?: string[];
    desiredDates?: string[];
}

export interface Shift {
    id: string;
    /** ISO offset date-time, e.g. "2026-10-26T06:00:00Z". */
    start: string;
    end: string;
    location: string;
    requiredSkill: string;
    employeeName?: string | null;
}

export interface ScheduleInput {
    employees: Employee[];
    shifts: Shift[];
}

export interface ScheduleOutput {
    shifts: Pick<Shift, "id" | "employeeName">[];
}

/** What every page reads: the input with the solver's assignments folded onto its shifts. */
export type Schedule = ScheduleInput;

/**
 * The output only carries each shift's employeeName, not the problem itself,
 * so it is folded back onto the input before anything is drawn.
 * Called with no output before the first solve.
 */
export function mergeSchedule(input: ScheduleInput, output: ScheduleOutput | undefined): Schedule {
    const assignments = indexBy(output?.shifts ?? [], (shift) => shift.id);
    return {
        ...input,
        shifts: (input?.shifts ?? []).map((shift) => {
            const assignment = assignments.get(shift.id);
            return assignment ? { ...shift, employeeName: assignment.employeeName } : shift;
        }),
    };
}

/** How an employee feels about the days a shift touches, worst first. */
export type Availability = "unavailable" | "undesired" | "desired" | "neutral";

export const AVAILABILITY_LABELS: Record<Availability, string> = {
    unavailable: "Unavailable",
    undesired: "Undesired",
    desired: "Desired",
    neutral: "No preference",
};

/**
 * The colour of each availability, as the old page's style.css had it: red for
 * unavailable, orange for undesired, green for desired and the brand colour otherwise.
 */
export const AVAILABILITY_TINTS: Record<Availability, TimelineItemTint> = {
    unavailable: { state: "negative" },
    undesired: { state: "warning" },
    desired: { state: "positive" },
    neutral: { variant: "default" },
};

/** All calendar days a shift touches, in the offset it starts in; its end is exclusive. */
export function shiftDates(shift: Pick<Shift, "start" | "end">): string[] {
    const start = OffsetDateTime.parse(shift.start);
    const end = OffsetDateTime.parse(shift.end).withOffsetSameInstant(start.offset()).toLocalDateTime();
    const dates: string[] = [];
    for (let date = start.toLocalDate(); date.atStartOfDay().isBefore(end); date = date.plusDays(1)) {
        dates.push(date.toString());
    }
    return dates;
}

export function availability(shift: Pick<Shift, "start" | "end">, employee: Employee): Availability {
    const dates = shiftDates(shift);
    const touches = (employeeDates: string[] | undefined) => dates.some((date) => employeeDates?.includes(date));
    if (touches(employee.unavailableDates)) {
        return "unavailable";
    }
    if (touches(employee.undesiredDates)) {
        return "undesired";
    }
    if (touches(employee.desiredDates)) {
        return "desired";
    }
    return "neutral";
}

export function hasSkill(employee: Employee, skill: string): boolean {
    return employee.skills.includes(skill);
}

/**
 * The offset the schedule's dates are in: that of its first shift. The
 * timeline shows every shift at its wall-clock time in that offset (rather than
 * in the browser's time zone), so the employees' calendar days line up with it.
 */
export function scheduleOffsetSeconds(schedule: Schedule | undefined): number | undefined {
    const first = schedule?.shifts[0];
    return first ? OffsetDateTime.parse(first.start).offset().totalSeconds() : undefined;
}

/** The instant a calendar day starts in the given offset, in epoch millis. */
export function startOfDay(date: string, offsetSeconds: number): number {
    return (LocalDate.parse(date).atStartOfDay().toEpochSecond(ZoneOffset.ofTotalSeconds(offsetSeconds))) * 1000;
}

/** The schedule's first week, from midnight of its first shift's day; the rest is a scroll away. */
export function firstWeek(schedule: Schedule | undefined): { start: number; end: number } | undefined {
    const offsetSeconds = scheduleOffsetSeconds(schedule);
    if (!schedule || offsetSeconds === undefined) {
        return undefined;
    }
    const firstDay = schedule.shifts
        .map((shift) => OffsetDateTime.parse(shift.start)
            .withOffsetSameInstant(ZoneOffset.ofTotalSeconds(offsetSeconds))
            .toLocalDate()
            .toString())
        .sort()[0]!;
    const start = startOfDay(firstDay, offsetSeconds);
    return { start, end: start + 7 * 86_400_000 };
}

const TIME = DateTimeFormatter.ofPattern("HH:mm");

/** A shift's wall-clock hours in its own offset, e.g. "06:00 - 14:00". */
export function formatShiftTime(shift: Pick<Shift, "start" | "end">): string {
    const start = OffsetDateTime.parse(shift.start);
    const end = OffsetDateTime.parse(shift.end).withOffsetSameInstant(start.offset());
    return `${start.format(TIME)} - ${end.format(TIME)}`;
}

/** A day and time in its own offset, e.g. "Mon 26 Oct 06:00". */
export function formatDateTime(dateTime: string): string {
    const value = OffsetDateTime.parse(dateTime);
    return `${formatDate(value.toLocalDate().toString())} ${value.format(TIME)}`;
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A calendar day, e.g. "Mon 26 Oct". */
export function formatDate(date: string): string {
    const value = LocalDate.parse(date);
    return `${DAYS[value.dayOfWeek().ordinal()]} ${value.dayOfMonth()} ${MONTHS[value.monthValue() - 1]}`;
}

export function isAssigned(shift: Shift): boolean {
    return shift.employeeName != null;
}

/** The distinct locations of the shifts, in alphabetical order. */
export function locations(schedule: Schedule | undefined): string[] {
    return [...new Set((schedule?.shifts ?? []).map((shift) => shift.location))].sort();
}
