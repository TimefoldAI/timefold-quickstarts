import { indexBy, VIZ_CATEGORY_COUNT, type VizCategory } from "@timefoldai/viz-core";

// The Models API contract, mirroring the DTOs in org.acme.schooltimetabling.dto.

export type DayOfWeek = "MONDAY" | "TUESDAY" | "WEDNESDAY" | "THURSDAY" | "FRIDAY" | "SATURDAY" | "SUNDAY";

export interface Timeslot {
    id: string;
    dayOfWeek: DayOfWeek;
    /** ISO local time, e.g. "08:30:00". */
    startTime: string;
    endTime: string;
}

export interface Room {
    id: string;
    name: string;
}

export interface Lesson {
    id: string;
    subject: string;
    teacher: string;
    studentGroup: string;
    timeslotId?: string | null;
    roomId?: string | null;
}

export interface TimetableInput {
    timeslots: Timeslot[];
    rooms: Room[];
    lessons: Lesson[];
}

export interface TimetableOutput {
    lessons: Pick<Lesson, "id" | "timeslotId" | "roomId">[];
}

/** What every page reads: the input with the solver's assignments folded onto its lessons. */
export type Timetable = TimetableInput;

/**
 * The output only carries each lesson's timeslotId/roomId, not the problem
 * itself, so it is folded back onto the input before anything is drawn.
 * Called with no output before the first solve.
 */
export function mergeTimetable(input: TimetableInput, output: TimetableOutput | undefined): Timetable {
    const assignments = indexBy(output?.lessons ?? [], (lesson) => lesson.id);
    return {
        ...input,
        lessons: (input?.lessons ?? []).map((lesson) => {
            const assignment = assignments.get(lesson.id);
            return assignment ? { ...lesson, timeslotId: assignment.timeslotId, roomId: assignment.roomId } : lesson;
        }),
    };
}

const DAYS_OF_WEEK: DayOfWeek[] = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];

export function compareTimeslots(a: Timeslot, b: Timeslot): number {
    return DAYS_OF_WEEK.indexOf(a.dayOfWeek) - DAYS_OF_WEEK.indexOf(b.dayOfWeek)
        || a.startTime.localeCompare(b.startTime);
}

export function formatTimeslot(timeslot: Timeslot): string {
    const day = timeslot.dayOfWeek.charAt(0) + timeslot.dayOfWeek.slice(1).toLowerCase();
    return `${day} ${timeslot.startTime.slice(0, 5)} - ${timeslot.endTime.slice(0, 5)}`;
}

export function isAssigned(lesson: Lesson): boolean {
    return lesson.timeslotId != null && lesson.roomId != null;
}

/**
 * One palette colour per subject, handed out in alphabetical order so that up
 * to VIZ_CATEGORY_COUNT subjects never share a colour (a hash would collide).
 */
export function subjectCategories(lessons: Lesson[]): Map<string, VizCategory> {
    const subjects = [...new Set(lessons.map((lesson) => lesson.subject))].sort();
    return new Map(subjects.map((subject, i) => [subject, ((i % VIZ_CATEGORY_COUNT) + 1) as VizCategory]));
}
