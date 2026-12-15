import { describe, expect, it } from "vitest";

import { buildMapData, facilityMarkerId, locationsKey } from "./map-data.ts";
import { distanceInMeters, facilityColors, type FacilityPlanInput, formatDistance, mergePlan, summarize } from "./plan.ts";

const input: FacilityPlanInput = {
    facilities: [
        { id: "f1", location: { latitude: 51.5, longitude: -0.1 }, setupCost: 40000, capacity: 100 },
        { id: "f2", location: { latitude: 51.6, longitude: -0.2 }, setupCost: 60000, capacity: 100 },
    ],
    consumers: [
        { id: "c1", location: { latitude: 51.51, longitude: -0.1 }, demand: 10 },
        { id: "c2", location: { latitude: 51.52, longitude: -0.11 }, demand: 20 },
    ],
};

const solved = mergePlan(input, {
    consumers: [
        { id: "c1", facilityId: "f1", distanceInMeters: 1112 },
        { id: "c2", facilityId: null, distanceInMeters: null },
    ],
    facilities: [
        { id: "f1", used: true, usedCapacity: 10, consumerCount: 1 },
        { id: "f2", used: false, usedCapacity: 0, consumerCount: 0 },
    ],
});

describe("mergePlan", () => {
    it("returns the input as-is before the first solve", () => {
        expect(mergePlan(input, undefined)).toEqual(input);
    });

    it("folds the solver's decisions onto consumers and facilities, keeping input details", () => {
        expect(solved.consumers[0]).toEqual({ ...input.consumers[0], facilityId: "f1", distanceInMeters: 1112 });
        expect(solved.consumers[1]!.facilityId).toBeNull();
        expect(solved.facilities[0]).toEqual({ ...input.facilities[0], used: true, usedCapacity: 10, consumerCount: 1 });
        expect(solved.facilities[1]!.used).toBe(false);
    });
});

describe("summarize", () => {
    it("counts used facilities, their setup cost share and the consumer distance", () => {
        expect(summarize(solved)).toEqual({
            usedFacilities: 1,
            totalFacilities: 2,
            setupCost: 40000,
            setupCostPercentage: 40,
            totalDistanceInMeters: 1112,
            assignedConsumers: 1,
            unassignedConsumers: 1,
        });
    });

    it("falls back to the haversine distance when the output carries none", () => {
        const plan = { ...input, consumers: [{ ...input.consumers[0]!, facilityId: "f1" }] };
        expect(summarize(plan).totalDistanceInMeters).toBe(
            distanceInMeters(input.consumers[0]!.location, input.facilities[0]!.location),
        );
    });
});

describe("distanceInMeters", () => {
    it("measures a hundredth of a degree of latitude as about 1.1 km", () => {
        expect(distanceInMeters({ latitude: 51.5, longitude: 0 }, { latitude: 51.51, longitude: 0 })).toBe(1112);
    });
});

describe("formatDistance", () => {
    it("uses metres below a kilometre and kilometres above", () => {
        expect(formatDistance(800)).toBe("800 m");
        expect(formatDistance(1500)).toBe("1.5 km");
        expect(formatDistance(51234)).toBe("51 km");
    });
});

describe("facilityColors", () => {
    it("gives distinct facilities distinct colours", () => {
        const colors = facilityColors(input.facilities);
        expect(colors.get("f1")).not.toBe(colors.get("f2"));
    });
});

describe("buildMapData", () => {
    it("draws a line from each assigned consumer to its facility, in the facility's group", () => {
        const { markers, routes } = buildMapData(solved);

        expect(routes).toHaveLength(1);
        expect(routes[0]).toMatchObject({ group: "f1", path: [[-0.1, 51.51], [-0.1, 51.5]] });
        expect(markers.find((marker) => marker.id === facilityMarkerId("f2"))?.muted).toBe(true);
        expect(markers.find((marker) => marker.id === facilityMarkerId("f1"))?.muted).toBe(false);
        expect(markers.find((marker) => marker.id === "consumer:c2")?.group).toBeUndefined();
    });

    it("keys the camera fit on locations only, so a solve does not re-frame the map", () => {
        expect(locationsKey(solved)).toBe(locationsKey(input));
    });
});
