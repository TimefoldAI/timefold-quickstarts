import { describe, expect, it } from "vitest";

import {
    airportCategories,
    daySpan,
    flightWindow,
    mergeSchedule,
    openFlights,
    type ScheduleInput,
    unassignedSeats,
} from "./schedule.ts";

const input: ScheduleInput = {
    airports: [
        { code: "LHR", name: "London Heathrow", latitude: 51.5, longitude: -0.5 },
        { code: "JFK", name: "New York JFK", latitude: 40.6, longitude: -73.8 },
    ],
    employees: [{ id: "crew-1", name: "Amy Cole", homeAirportCode: "LHR", skills: ["Pilot"] }],
    flights: [
        {
            flightNumber: "XQ2",
            departureAirportCode: "JFK",
            departureUTCDateTime: "2026-12-08T10:00:00Z",
            arrivalAirportCode: "LHR",
            arrivalUTCDateTime: "2026-12-08T18:00:00Z",
        },
        {
            flightNumber: "XQ1",
            departureAirportCode: "LHR",
            departureUTCDateTime: "2026-12-07T08:00:00Z",
            arrivalAirportCode: "JFK",
            arrivalUTCDateTime: "2026-12-07T16:00:00Z",
        },
    ],
    flightAssignments: [
        { id: "s1", flightNumber: "XQ2", indexInFlight: 1, requiredSkill: "Pilot" },
        { id: "s2", flightNumber: "XQ1", indexInFlight: 2, requiredSkill: "Flight attendant" },
        { id: "s3", flightNumber: "XQ1", indexInFlight: 1, requiredSkill: "Pilot", employeeId: "crew-1" },
    ],
};

describe("mergeSchedule", () => {
    it("returns the input as-is before the first solve", () => {
        expect(mergeSchedule(input, undefined)).toEqual(input);
    });

    it("folds each seat's crew member onto the input, keeping input order and details", () => {
        const merged = mergeSchedule(input, {
            flightAssignments: [
                { id: "s1", employeeId: "crew-1" },
                { id: "s3", employeeId: null },
            ],
        });

        expect(merged.flightAssignments).toEqual([
            { ...input.flightAssignments[0], employeeId: "crew-1" },
            input.flightAssignments[1],
            { ...input.flightAssignments[2], employeeId: null },
        ]);
        expect(merged.flights).toBe(input.flights);
    });
});

describe("unassignedSeats", () => {
    it("lists seats without crew in departure order, then by place in the flight", () => {
        expect(unassignedSeats(input).map((seat) => seat.id)).toEqual(["s2", "s1"]);
    });
});

describe("flightWindow", () => {
    it("spans the first departure to the last arrival", () => {
        expect(flightWindow(input.flights)).toEqual({
            start: Date.parse("2026-12-07T08:00:00Z"),
            end: Date.parse("2026-12-08T18:00:00Z"),
        });
    });

    it("has no window without flights", () => {
        expect(flightWindow([])).toBeUndefined();
    });
});

describe("daySpan", () => {
    it("covers one whole UTC day", () => {
        expect(daySpan("2026-12-07")).toEqual({
            start: Date.parse("2026-12-07T00:00:00Z"),
            end: Date.parse("2026-12-08T00:00:00Z"),
        });
    });
});

describe("airportCategories", () => {
    it("gives distinct airports distinct colours", () => {
        const categories = airportCategories(input.airports);

        expect(categories.get("LHR")).not.toBe(categories.get("JFK"));
    });
});

describe("openFlights", () => {
    it("groups open seats per flight in departure order, counting each missing skill", () => {
        const open = openFlights({
            ...input,
            flightAssignments: [
                ...input.flightAssignments,
                { id: "s4", flightNumber: "XQ1", indexInFlight: 3, requiredSkill: "Flight attendant" },
            ],
        });

        expect(open.map((row) => [row.flight.flightNumber, row.missing, row.seats])).toEqual([
            ["XQ1", [["Flight attendant", 2]], 2],
            ["XQ2", [["Pilot", 1]], 1],
        ]);
    });
});
