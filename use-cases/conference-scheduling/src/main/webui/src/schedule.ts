import { DateTimeFormatter, OffsetDateTime } from "@js-joda/core";
import { indexBy, VIZ_CATEGORY_COUNT, type VizCategory } from "@timefoldai/viz-core";

// The Models API contract, mirroring the DTOs in org.acme.conferencescheduling.dto.
// Only the fields the UI reads are typed; the rest of the input passes through untouched.

export interface TagPreferences {
    required?: string[];
    preferred?: string[];
    prohibited?: string[];
    undesired?: string[];
}

export interface TalkType {
    name: string;
}

export interface Timeslot {
    id: string;
    /** ISO offset date-time, e.g. "2027-02-01T10:15:00Z". */
    startDateTime: string;
    endDateTime: string;
    talkTypeNames?: string[];
    tags?: string[];
}

export interface Room {
    id: string;
    name: string;
    capacity?: number | null;
    talkTypeNames?: string[];
    unavailableTimeslotIds?: string[];
    tags?: string[];
}

export interface Speaker {
    id: string;
    name: string;
    unavailableTimeslotIds?: string[];
    timeslotTags?: TagPreferences;
    roomTags?: TagPreferences;
}

export interface Talk {
    code: string;
    title: string;
    talkTypeName: string;
    speakerIds: string[];
    themeTrackTags: string[];
    sectorTags: string[];
    contentTags?: string[];
    audienceTypes: string[];
    audienceLevel: number;
    language?: string;
    timeslotId?: string | null;
    roomId?: string | null;
}

export interface ScheduleInput {
    name?: string;
    talkTypes: TalkType[];
    timeslots: Timeslot[];
    rooms: Room[];
    speakers: Speaker[];
    talks: Talk[];
}

export interface ScheduleOutput {
    talks: Pick<Talk, "code" | "timeslotId" | "roomId">[];
}

/** What every page reads: the input with the solver's assignments folded onto its talks. */
export type Schedule = ScheduleInput;

/**
 * The output only carries each talk's timeslotId/roomId (keyed by talk code),
 * not the problem itself, so it is folded back onto the input before anything
 * is drawn. Called with no output before the first solve.
 */
export function mergeSchedule(input: ScheduleInput, output: ScheduleOutput | undefined): Schedule {
    const assignments = indexBy(output?.talks ?? [], (talk) => talk.code);
    return {
        ...input,
        talks: (input?.talks ?? []).map((talk) => {
            const assignment = assignments.get(talk.code);
            return assignment ? { ...talk, timeslotId: assignment.timeslotId, roomId: assignment.roomId } : talk;
        }),
    };
}

export function isAssigned(talk: Talk): boolean {
    return talk.timeslotId != null && talk.roomId != null;
}

export function compareTimeslots(a: Timeslot, b: Timeslot): number {
    const start = OffsetDateTime.parse(a.startDateTime).compareTo(OffsetDateTime.parse(b.startDateTime));
    return start !== 0 ? start : OffsetDateTime.parse(a.endDateTime).compareTo(OffsetDateTime.parse(b.endDateTime));
}

const TIME = DateTimeFormatter.ofPattern("HH:mm");

/** "Monday 10:15 - 11:00", in the timeslot's own offset. */
export function formatTimeslot(timeslot: Timeslot): string {
    const start = OffsetDateTime.parse(timeslot.startDateTime);
    const end = OffsetDateTime.parse(timeslot.endDateTime);
    const day = start.dayOfWeek().name();
    return `${day.charAt(0)}${day.slice(1).toLowerCase()} ${start.format(TIME)} - ${end.format(TIME)}`;
}

export function compareCodes(a: Talk, b: Talk): number {
    return a.code.localeCompare(b.code, undefined, { numeric: true });
}

/** The distinct values, sorted, so every page lists them in the same order. */
export function distinctSorted<T extends string | number>(values: T[]): T[] {
    return [...new Set(values)].sort((a, b) =>
        typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b)),
    );
}

/**
 * One palette colour per value, handed out in sorted order so that up to
 * VIZ_CATEGORY_COUNT values never share a colour (a hash would collide).
 */
export function categoriesOf(values: string[]): Map<string, VizCategory> {
    return new Map(distinctSorted(values).map((value, i) => [value, ((i % VIZ_CATEGORY_COUNT) + 1) as VizCategory]));
}
