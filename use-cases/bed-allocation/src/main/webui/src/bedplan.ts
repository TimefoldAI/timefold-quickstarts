import { indexBy, VIZ_CATEGORY_COUNT, type VizCategory } from "@timefoldai/viz-core";

// The Models API contract, mirroring the DTOs in org.acme.bedallocation.dto.

export type Gender = "MALE" | "FEMALE";
export type GenderLimitation = "ANY_GENDER" | "MALE_ONLY" | "FEMALE_ONLY" | "SAME_GENDER";

export interface Bed {
    id: string;
}

export interface Room {
    id: string;
    name: string;
    capacity: number;
    genderLimitation: GenderLimitation;
    equipments?: string[];
    beds: Bed[];
}

export interface Department {
    id: string;
    name: string;
    minimumAge?: number | null;
    maximumAge?: number | null;
    specialtyToPriority?: Record<string, number>;
    rooms: Room[];
}

export interface Stay {
    id: string;
    patientName: string;
    patientGender: Gender;
    patientAge: number;
    patientPreferredMaximumRoomCapacity?: number | null;
    patientRequiredEquipments?: string[];
    patientPreferredEquipments?: string[];
    /** ISO local date of the first night. */
    arrivalDate: string;
    /** ISO local date of departure. */
    departureDate: string;
    specialty: string;
    bedId?: string | null;
    pinned?: boolean | null;
}

export interface BedPlanInput {
    departments: Department[];
    stays: Stay[];
}

export interface BedPlanOutput {
    stays: Pick<Stay, "id" | "bedId">[];
}

/** What every page reads: the input with the solver's bed assignments folded onto its stays. */
export type BedPlan = BedPlanInput;

/**
 * The output only carries each stay's bedId, not the problem itself, so it is
 * folded back onto the input before anything is drawn. Called with no output
 * before the first solve.
 */
export function mergeBedPlan(input: BedPlanInput, output: BedPlanOutput | undefined): BedPlan {
    const assignments = indexBy(output?.stays ?? [], (stay) => stay.id);
    return {
        ...input,
        stays: (input?.stays ?? []).map((stay) => {
            const assignment = assignments.get(stay.id);
            return assignment ? { ...stay, bedId: assignment.bedId } : stay;
        }),
    };
}

export function isAssigned(stay: Stay): boolean {
    return stay.bedId != null;
}

// =====================================================================================
// Dates
// =====================================================================================

/** Local midnight of an ISO date, so a day on the chart is a calendar day. */
export function toEpochMillis(value: string | null | undefined): number | undefined {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
    if (!match) return undefined;
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).getTime();
}

/** Whole nights between arrival and departure, immune to daylight saving changes. */
export function stayNights(stay: Pick<Stay, "arrivalDate" | "departureDate">): number {
    const start = toEpochMillis(stay.arrivalDate);
    const end = toEpochMillis(stay.departureDate);
    if (start === undefined || end === undefined) return 0;
    return Math.round((end - start) / 86_400_000);
}

export function formatNights(nights: number): string {
    return `${nights} ${nights === 1 ? "night" : "nights"}`;
}

/** First arrival to last departure over all stays. */
export function planWindow(stays: Stay[]): { start: number; end: number } | undefined {
    const millis = stays.flatMap((stay) => [toEpochMillis(stay.arrivalDate), toEpochMillis(stay.departureDate)])
        .filter((value): value is number => value !== undefined);
    if (millis.length === 0) return undefined;
    const start = Math.min(...millis);
    const end = Math.max(...millis);
    return end > start ? { start, end } : undefined;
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

// =====================================================================================
// Beds as rows
// =====================================================================================

/** One timeline row: a bed with the room and department it sits in. */
export interface BedRow {
    bed: Bed;
    /** 1-based place of the bed within its room. */
    number: number;
    room: Room;
    department: Department;
}

/** Every bed, in department, room and bed order. */
export function bedRows(plan: BedPlan | undefined): BedRow[] {
    return (plan?.departments ?? []).flatMap((department) =>
        department.rooms.flatMap((room) =>
            room.beds.map((bed, i) => ({ bed, number: i + 1, room, department })),
        ),
    );
}

// =====================================================================================
// Colours and labels
// =====================================================================================

/** The genders get fixed palette slots, so the same gender always reads as the same colour. */
export const GENDER_CATEGORY: Record<Gender, VizCategory> = { MALE: 1, FEMALE: 2 };

export const GENDER_LABEL: Record<Gender, string> = { MALE: "Male", FEMALE: "Female" };

export const GENDER_LIMITATION_LABEL: Record<GenderLimitation, string> = {
    ANY_GENDER: "Any gender",
    MALE_ONLY: "Male only",
    FEMALE_ONLY: "Female only",
    SAME_GENDER: "Same gender",
};

/** "Jane Doe (F)", as the old page labelled a stay. */
export function stayLabel(stay: Stay): string {
    return `${stay.patientName} (${stay.patientGender.charAt(0)})`;
}

/**
 * One palette colour per specialty, after the two gender slots, handed out in
 * alphabetical order so distinct specialties do not share a colour while the
 * palette lasts.
 */
export function specialtyCategories(stays: Stay[]): Map<string, VizCategory> {
    const specialties = [...new Set(stays.map((stay) => stay.specialty))].sort();
    const offset = Object.keys(GENDER_CATEGORY).length;
    return new Map(
        specialties.map((specialty, i) => [specialty, (((i + offset) % VIZ_CATEGORY_COUNT) + 1) as VizCategory]),
    );
}

/** Preferred equipment not already required: what the old page showed as the grey "preferred" badges. */
export function extraPreferredEquipments(stay: Stay): string[] {
    const required = new Set(stay.patientRequiredEquipments ?? []);
    return [...(stay.patientPreferredEquipments ?? [])].filter((e) => !required.has(e)).sort();
}
