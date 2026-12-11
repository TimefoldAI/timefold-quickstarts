import { describe, expect, it } from "vitest";

import {
    applyRecommendation,
    formatDrivingTime,
    isLate,
    mergeRoutePlan,
    nextVisitId,
    type RoutePlanInput,
    type RoutePlanOutput,
    toModelInput,
    toOffsetDateTime,
    totalDrivingTimeSeconds,
    vehicleColors,
    vehicleLegs,
    type VisitInput,
} from "./routePlan.ts";

const home = { latitude: 50.85, longitude: 4.35 };

function visit(id: string, demand = 1): VisitInput {
    return {
        id,
        name: `Visit ${id}`,
        location: { latitude: 50.8 + Number(id) / 100, longitude: 4.3 },
        demand,
        minStartTime: "2026-01-05T08:00:00+01:00",
        maxEndTime: "2026-01-05T12:00:00+01:00",
        serviceDurationMinutes: 30,
    };
}

const input: RoutePlanInput = {
    startDateTime: "2026-01-05T07:00:00+01:00",
    endDateTime: "2026-01-05T19:00:00+01:00",
    vehicles: [
        { id: "A", capacity: 10, homeLocation: home, departureTime: "2026-01-05T07:30:00+01:00" },
        { id: "B", capacity: 5, homeLocation: home, departureTime: "2026-01-05T07:30:00+01:00", visitIds: ["3"] },
    ],
    visits: [visit("1", 2), visit("2", 3), visit("3", 4)],
};

const output: RoutePlanOutput = {
    vehicles: [
        { id: "A", visitIds: ["1", "2"], totalDemand: 5, totalDrivingTimeSeconds: 3600, arrivalTime: "2026-01-05T10:00:00+01:00" },
        { id: "B", visitIds: [], totalDemand: 0, totalDrivingTimeSeconds: 0, arrivalTime: null },
    ],
    visits: [
        {
            id: "1",
            vehicleId: "A",
            arrivalTime: "2026-01-05T07:50:00+01:00",
            startServiceTime: "2026-01-05T08:00:00+01:00",
            departureTime: "2026-01-05T08:30:00+01:00",
            drivingTimeSecondsFromPreviousStandstill: 1200,
        },
        {
            id: "2",
            vehicleId: "A",
            arrivalTime: "2026-01-05T08:45:00+01:00",
            startServiceTime: "2026-01-05T08:45:00+01:00",
            departureTime: "2026-01-05T12:15:00+01:00",
            drivingTimeSecondsFromPreviousStandstill: 900,
        },
        { id: "3", vehicleId: null, arrivalTime: null, startServiceTime: null, departureTime: null, drivingTimeSecondsFromPreviousStandstill: null },
    ],
};

describe("mergeRoutePlan", () => {
    it("takes the assignment from the input's routes before the first solve", () => {
        const plan = mergeRoutePlan(input, undefined);

        expect(plan.vehicles.map((v) => v.visitIds)).toEqual([[], ["3"]]);
        expect(plan.vehicles[1]!.totalDemand).toBe(4);
        expect(plan.visits.map((v) => v.vehicleId)).toEqual([null, null, "B"]);
        expect(plan.visits[2]!.arrivalTime).toBeUndefined();
    });

    it("folds the solved routes and times onto the input, keeping its details", () => {
        const plan = mergeRoutePlan(input, output);

        expect(plan.vehicles[0]).toMatchObject({ id: "A", capacity: 10, visitIds: ["1", "2"], totalDrivingTimeSeconds: 3600 });
        expect(plan.vehicles[1]!.visitIds).toEqual([]);
        expect(plan.visits.map((v) => v.vehicleId)).toEqual(["A", "A", null]);
        expect(plan.visits[0]).toMatchObject({ name: "Visit 1", demand: 2, departureTime: "2026-01-05T08:30:00+01:00" });
        expect(plan.startDateTime).toBe(input.startDateTime);
    });
});

describe("helpers", () => {
    const plan = mergeRoutePlan(input, output);

    it("flags a visit serviced past its window as late", () => {
        expect(plan.visits.map(isLate)).toEqual([false, true, false]);
    });

    it("adds up the fleet's driving time, unknown when one route is not timed", () => {
        expect(totalDrivingTimeSeconds(plan)).toBe(3600);
        const edited = { ...plan, vehicles: [{ ...plan.vehicles[0]!, totalDrivingTimeSeconds: null }, plan.vehicles[1]!] };
        expect(totalDrivingTimeSeconds(edited)).toBeNull();
        expect(formatDrivingTime(5430)).toBe("1h 31m");
        expect(formatDrivingTime(null)).toBe("?");
    });

    it("gives distinct vehicles distinct colours", () => {
        const colors = vehicleColors(plan.vehicles);
        expect(colors.get("A")).not.toBe(colors.get("B"));
    });

    it("splits a vehicle's day into travel, wait, service and the drive home", () => {
        const legs = vehicleLegs(plan);
        expect(legs.map((leg) => leg.id)).toEqual(["1-travel", "1-wait", "1-service", "2-travel", "2-service", "A-home"]);
        expect(legs[0]!.start).toBe(Date.parse("2026-01-05T07:30:00+01:00"));
        expect(legs.find((leg) => leg.id === "2-service")!.late).toBe(true);
    });

    it("picks a new numeric visit id, or a unique one for non-numeric ids", () => {
        expect(nextVisitId(input.visits)).toBe("4");
        expect(nextVisitId([{ id: "x" }], 42)).toBe("visit-42");
    });

    it("keeps the plan's offset for a local date-time", () => {
        expect(toOffsetDateTime("2026-01-05T09:15", input.startDateTime)).toBe("2026-01-05T09:15:00+01:00");
        expect(toOffsetDateTime("2026-01-05T09:15", "2026-01-05T07:00:00Z")).toBe("2026-01-05T09:15:00Z");
    });

    it("strips the solver's output from the model input", () => {
        const modelInput = toModelInput(plan);
        expect(modelInput.vehicles[0]).toEqual({ ...input.vehicles[0], visitIds: ["1", "2"] });
        expect(modelInput.visits[0]).toEqual(input.visits[0]);
    });
});

describe("applyRecommendation", () => {
    const plan = mergeRoutePlan(input, output);
    const added = visit("4", 1);

    it("splices the visit into the route and clears the times it invalidates", () => {
        const { input: edited, output: kept } = applyRecommendation(plan, added, { vehicleId: "A", index: 1 });

        expect(edited.vehicles[0]!.visitIds).toEqual(["1", "4", "2"]);
        expect(edited.visits.map((v) => v.id)).toEqual(["1", "2", "3", "4"]);
        const merged = mergeRoutePlan(edited, kept);
        expect(merged.vehicles[0]).toMatchObject({ totalDemand: 6, totalDrivingTimeSeconds: null, arrivalTime: null });
        // The stop before the insertion point keeps its times; the ones from it onwards lose them.
        expect(merged.visits[0]!.departureTime).toBe("2026-01-05T08:30:00+01:00");
        expect(merged.visits[1]!.departureTime).toBeUndefined();
        expect(merged.visits[3]).toMatchObject({ id: "4", vehicleId: "A" });
        expect(totalDrivingTimeSeconds(merged)).toBeNull();
    });

    it("adds the visit to no route when the recommendation is to leave it unassigned", () => {
        const { input: edited, output: kept } = applyRecommendation(plan, added, null);

        expect(edited.vehicles.map((v) => v.visitIds)).toEqual([["1", "2"], []]);
        const merged = mergeRoutePlan(edited, kept);
        expect(merged.visits[3]!.vehicleId).toBeNull();
        expect(merged.visits[0]!.departureTime).toBe("2026-01-05T08:30:00+01:00");
    });
});
