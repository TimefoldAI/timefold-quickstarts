import { indexBy, VIZ_CATEGORY_COUNT, type VizCategory } from "@timefoldai/viz-core";

// The Models API contract, mirroring the DTOs in org.acme.flightcrewscheduling.dto.

export interface Airport {
    /** IATA 3-letter code. */
    code: string;
    name: string;
    latitude: number;
    longitude: number;
}

export interface Employee {
    id: string;
    name: string;
    homeAirportCode: string;
    /** E.g. "Pilot" or "Flight attendant". */
    skills: string[];
    /** ISO local dates, e.g. "2026-12-09". */
    unavailableDays?: string[];
}

export interface Flight {
    flightNumber: string;
    departureAirportCode: string;
    /** ISO date-time with a UTC offset. */
    departureUTCDateTime: string;
    arrivalAirportCode: string;
    arrivalUTCDateTime: string;
}

/** One crew seat on a flight. */
export interface FlightAssignment {
    id: string;
    flightNumber: string;
    indexInFlight: number;
    requiredSkill: string;
    employeeId?: string | null;
}

export interface ScheduleInput {
    airports: Airport[];
    employees: Employee[];
    flights: Flight[];
    flightAssignments: FlightAssignment[];
}

export interface ScheduleOutput {
    flightAssignments: Pick<FlightAssignment, "id" | "employeeId">[];
}

/** What every page reads: the input with the solver's crew choices folded onto its seats. */
export type Schedule = ScheduleInput;

/**
 * The output only carries each seat's employeeId, not the problem itself, so
 * it is folded back onto the input before anything is drawn. Called with no
 * output before the first solve.
 */
export function mergeSchedule(input: ScheduleInput, output: ScheduleOutput | undefined): Schedule {
    const assignments = indexBy(output?.flightAssignments ?? [], (seat) => seat.id);
    return {
        ...input,
        flightAssignments: (input?.flightAssignments ?? []).map((seat) => {
            const assignment = assignments.get(seat.id);
            return assignment ? { ...seat, employeeId: assignment.employeeId ?? null } : seat;
        }),
    };
}

export const PILOT_SKILL = "Pilot";

export function isPilot(employee: Employee): boolean {
    return employee.skills.includes(PILOT_SKILL);
}

export function isAssigned(seat: FlightAssignment): boolean {
    return seat.employeeId != null;
}

/**
 * One palette colour per airport, handed out in code order so that up to
 * VIZ_CATEGORY_COUNT airports never share a colour (a hash would collide).
 */
export function airportCategories(airports: Airport[]): Map<string, VizCategory> {
    const codes = [...new Set(airports.map((airport) => airport.code))].sort();
    return new Map(codes.map((code, i) => [code, ((i % VIZ_CATEGORY_COUNT) + 1) as VizCategory]));
}

const DAY_MILLIS = 24 * 60 * 60 * 1000;

/** An unavailable day as a UTC [start, end) span: the timeline shows UTC, like the flight times. */
export function daySpan(isoDate: string): { start: number; end: number } {
    const start = Date.parse(`${isoDate}T00:00:00Z`);
    return { start, end: start + DAY_MILLIS };
}

/** From the first departure to the last arrival: the window the timelines open on. */
export function flightWindow(flights: Flight[]): { start: number; end: number } | undefined {
    if (flights.length === 0) return undefined;
    const departures = flights.map((flight) => Date.parse(flight.departureUTCDateTime));
    const arrivals = flights.map((flight) => Date.parse(flight.arrivalUTCDateTime));
    return { start: Math.min(...departures), end: Math.max(...arrivals) };
}

const UTC_FORMAT = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
});

/** E.g. "Mon 07 Dec, 14:00 UTC". */
export function formatUtc(dateTime: string): string {
    return `${UTC_FORMAT.format(new Date(dateTime))} UTC`;
}

export function route(flight: Flight): string {
    return `${flight.departureAirportCode} → ${flight.arrivalAirportCode}`;
}

/** Seats without a crew member, in departure order, then by their place in the flight. */
export function unassignedSeats(schedule: Schedule): FlightAssignment[] {
    const flights = indexBy(schedule.flights, (flight) => flight.flightNumber);
    const departure = (seat: FlightAssignment) =>
        Date.parse(flights.get(seat.flightNumber)?.departureUTCDateTime ?? "") || 0;
    return schedule.flightAssignments
        .filter((seat) => !isAssigned(seat))
        .sort((a, b) => departure(a) - departure(b)
            || a.flightNumber.localeCompare(b.flightNumber)
            || a.indexInFlight - b.indexInFlight);
}

/** A flight that still has seats without crew, and how many of each skill it misses. */
export interface OpenFlight {
    flight: Flight;
    /** Required skill to number of open seats, in skill order. */
    missing: [string, number][];
    seats: number;
}

/** The flights with seats nobody flies yet, in departure order: one row per flight, not per seat. */
export function openFlights(schedule: Schedule): OpenFlight[] {
    const flights = indexBy(schedule.flights, (flight) => flight.flightNumber);
    const byFlight = new Map<string, FlightAssignment[]>();
    for (const seat of unassignedSeats(schedule)) {
        byFlight.set(seat.flightNumber, [...(byFlight.get(seat.flightNumber) ?? []), seat]);
    }
    return [...byFlight.entries()].flatMap(([flightNumber, seats]) => {
        const flight = flights.get(flightNumber);
        if (!flight) return [];
        const counts = new Map<string, number>();
        for (const seat of seats) counts.set(seat.requiredSkill, (counts.get(seat.requiredSkill) ?? 0) + 1);
        return [{ flight, missing: [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)), seats: seats.length }];
    });
}
