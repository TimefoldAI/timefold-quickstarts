import { epochMilliOf, formatIsoDate, indexBy, timeZoneOffsetOf, VIZ_CATEGORY_COUNT, type VizCategory } from "@timefoldai/viz-core";

// The Models API contract, mirroring the DTOs in org.acme.meetingschedule.dto.

export interface Person {
    id: string;
    fullName: string;
}

export interface Room {
    id: string;
    name: string;
    capacity: number;
}

export interface OfficeHours {
    startDateTime: string;
    endDateTime: string;
}

export interface TimeConfiguration {
    granularityInMinutes: number;
    days: OfficeHours[];
}

export interface Meeting {
    id: string;
    topic: string;
    durationInMinutes: number;
    requiredAttendeeIds: string[];
    preferredAttendeeIds: string[];
    pinned?: boolean | null;
    // The solver's decisions: an input may already carry a room and a start, the output adds the end.
    roomId?: string | null;
    startDateTime?: string | null;
    endDateTime?: string | null;
}

export interface MeetingScheduleInput {
    people: Person[];
    rooms: Room[];
    timeConfiguration: TimeConfiguration;
    meetings: Meeting[];
}

export interface MeetingScheduleOutput {
    meetings: Pick<Meeting, "id" | "roomId" | "startDateTime" | "endDateTime">[];
}

/** What every page reads: the input with the solver's room and start folded onto each meeting. */
export type MeetingSchedule = MeetingScheduleInput;

/**
 * The output only carries each meeting's room, start and end, not the problem itself, so it is folded back onto
 * the input before anything is drawn. Called with no output before the first solve.
 */
export function mergeSchedule(input: MeetingScheduleInput, output: MeetingScheduleOutput | undefined): MeetingSchedule {
    const solved = indexBy(output?.meetings ?? [], (meeting) => meeting.id);
    return {
        ...input,
        meetings: (input?.meetings ?? []).map((meeting) => {
            const assignment = solved.get(meeting.id);
            return assignment
                ? {
                      ...meeting,
                      roomId: assignment.roomId,
                      startDateTime: assignment.startDateTime,
                      endDateTime: assignment.endDateTime,
                  }
                : meeting;
        }),
    };
}

export type AssignedMeeting = Meeting & { roomId: string; startDateTime: string };

export function isAssigned(meeting: Meeting): meeting is AssignedMeeting {
    return meeting.roomId != null && meeting.startDateTime != null;
}

const MINUTE_MILLIS = 60_000;
const HOUR_MILLIS = 60 * MINUTE_MILLIS;
const DAY_MILLIS = 24 * HOUR_MILLIS;

/**
 * A meeting's time span in epoch milliseconds. The output states when a meeting ends; an input that already
 * carries an assignment only states its start, so the end then follows from the duration.
 */
export function meetingSpan(meeting: AssignedMeeting): { start: number; end: number } {
    const start = epochMilliOf(meeting.startDateTime);
    const end = meeting.endDateTime ? epochMilliOf(meeting.endDateTime) : start + meeting.durationInMinutes * MINUTE_MILLIS;
    return { start, end };
}

/** Everyone attending a meeting, required first; someone listed as both only counts as required. */
export function attendees(meeting: Meeting): { personId: string; required: boolean }[] {
    const required = new Set(meeting.requiredAttendeeIds);
    return [
        ...meeting.requiredAttendeeIds.map((personId) => ({ personId, required: true })),
        ...meeting.preferredAttendeeIds.filter((personId) => !required.has(personId)).map((personId) => ({ personId, required: false })),
    ];
}

export function attendeeCount(meeting: Meeting): number {
    return attendees(meeting).length;
}

/**
 * Each room gets a fixed palette colour by its place in the input, so a meeting keeps its colour when the solver
 * moves it in time and when the reader switches between the person and room pages.
 */
export function roomCategories(rooms: Room[]): Map<string, VizCategory> {
    return new Map(rooms.map((room, i) => [room.id, ((i % VIZ_CATEGORY_COUNT) + 1) as VizCategory]));
}

/** What is wrong with where and when a meeting is held, as the hard and medium constraints see it. */
export interface MeetingIssues {
    /** Another meeting is held in the same room at the same time. */
    roomConflict: boolean;
    /** The room seats fewer people than attend. */
    overCapacity: boolean;
    /** A required attendee is expected in another meeting at the same time. */
    requiredConflict: boolean;
    /** Someone has to skip this or an overlapping meeting they would prefer to attend. */
    preferredConflict: boolean;
}

function overlaps(a: { start: number; end: number }, b: { start: number; end: number }): boolean {
    return a.start < b.end && b.start < a.end;
}

/** The issues of every assigned meeting, by meeting id. */
export function meetingIssues(schedule: MeetingSchedule): Map<string, MeetingIssues> {
    const rooms = indexBy(schedule.rooms, (room) => room.id);
    const assigned = schedule.meetings.filter(isAssigned).map((meeting) => ({
        meeting,
        span: meetingSpan(meeting),
        attendees: new Map(attendees(meeting).map((attendee) => [attendee.personId, attendee.required])),
    }));
    const issues = new Map<string, MeetingIssues>();
    for (const { meeting, span, attendees: mine } of assigned) {
        const capacity = rooms.get(meeting.roomId)?.capacity;
        const result: MeetingIssues = {
            roomConflict: false,
            overCapacity: capacity !== undefined && mine.size > capacity,
            requiredConflict: false,
            preferredConflict: false,
        };
        for (const other of assigned) {
            if (other.meeting.id === meeting.id || !overlaps(span, other.span)) continue;
            if (other.meeting.roomId === meeting.roomId) result.roomConflict = true;
            for (const [personId, required] of mine) {
                const otherRequired = other.attendees.get(personId);
                if (otherRequired === undefined) continue;
                if (required && otherRequired) result.requiredConflict = true;
                else result.preferredConflict = true;
            }
        }
        issues.set(meeting.id, result);
    }
    return issues;
}

export function hasHardIssue(issues: MeetingIssues | undefined): boolean {
    return !!issues && (issues.roomConflict || issues.overCapacity || issues.requiredConflict);
}

/** The issues in words, for a popover and the screen reader; `hard` ones break a hard constraint. */
export function issueLabels(issues: MeetingIssues | undefined): { label: string; hard: boolean }[] {
    if (!issues) return [];
    const labels: { label: string; hard: boolean }[] = [];
    if (issues.roomConflict) labels.push({ label: "Room double-booked", hard: true });
    if (issues.overCapacity) labels.push({ label: "Room too small", hard: true });
    if (issues.requiredConflict) labels.push({ label: "Required attendee double-booked", hard: true });
    if (issues.preferredConflict) labels.push({ label: "Attendance overlap", hard: false });
    return labels;
}

/** The dataset's UTC offset, taken from its office hours, so the chart reads in the office's own time. */
export function scheduleOffsetSeconds(schedule: MeetingSchedule | undefined): number {
    const sample = schedule?.timeConfiguration?.days[0]?.startDateTime;
    return (sample && timeZoneOffsetOf(sample)) || 0;
}

/** The office hours as epoch millisecond spans, in chronological order. */
export function officeSpans(schedule: MeetingSchedule | undefined): { start: number; end: number }[] {
    return (schedule?.timeConfiguration?.days ?? [])
        .map((day) => ({ start: epochMilliOf(day.startDateTime), end: epochMilliOf(day.endDateTime) }))
        .filter((span) => Number.isFinite(span.start) && Number.isFinite(span.end) && span.start < span.end)
        .toSorted((a, b) => a.start - b.start);
}

/**
 * How far the reader can pan: from the midnight before the first office day to the midnight after the last, at
 * the dataset's offset, stretched to any meeting placed outside them.
 */
export function scheduleBounds(schedule: MeetingSchedule | undefined): { min: number; max: number } | undefined {
    const spans = officeSpans(schedule);
    if (spans.length === 0) return undefined;
    const offsetMillis = scheduleOffsetSeconds(schedule) * 1000;
    let min = Math.min(...spans.map((span) => span.start));
    let max = Math.max(...spans.map((span) => span.end));
    for (const meeting of schedule?.meetings.filter(isAssigned) ?? []) {
        const span = meetingSpan(meeting);
        min = Math.min(min, span.start);
        max = Math.max(max, span.end);
    }
    const floorDay = (millis: number) => Math.floor((millis + offsetMillis) / DAY_MILLIS) * DAY_MILLIS - offsetMillis;
    return { min: floorDay(min), max: floorDay(max - 1) + DAY_MILLIS };
}

/**
 * The time outside office hours within `bounds`: the evenings, nights and any day without office hours. The old
 * page folded that time away; the chart shades it instead.
 */
export function closedSpans(
    schedule: MeetingSchedule | undefined,
    bounds: { min: number; max: number },
): { start: number; end: number }[] {
    const closed: { start: number; end: number }[] = [];
    let cursor = bounds.min;
    for (const span of officeSpans(schedule)) {
        if (span.start > cursor) closed.push({ start: cursor, end: Math.min(span.start, bounds.max) });
        cursor = Math.max(cursor, span.end);
    }
    if (cursor < bounds.max) closed.push({ start: cursor, end: bounds.max });
    return closed.filter((span) => span.start < span.end);
}

/** The office hours of the first day, which the chart opens on, as the old page did. */
export function firstDayWindow(schedule: MeetingSchedule | undefined): { start: number; end: number } | undefined {
    return officeSpans(schedule)[0];
}

/** `yyyy-MM-dd HH:mm` in the dataset's offset. */
export function formatDateTime(iso: string | null | undefined, offsetSeconds?: number): string {
    return iso ? formatIsoDate(iso, offsetSeconds).slice(0, 16) : "";
}

/** `HH:mm` of an epoch millisecond instant in the dataset's offset. */
export function formatClock(millis: number, offsetSeconds: number): string {
    return new Date(millis + offsetSeconds * 1000).toISOString().slice(11, 16);
}

export function formatMinutes(minutes: number): string {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return hours === 0 ? `${rest} min` : rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}
