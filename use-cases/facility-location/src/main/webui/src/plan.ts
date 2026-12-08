import { indexBy, VIZ_CATEGORY_COUNT } from "@timefoldai/viz-core";

// The Models API contract, mirroring the DTOs in org.acme.facilitylocation.dto.

export interface Location {
    /** Decimal degrees. */
    latitude: number;
    longitude: number;
}

export interface Facility {
    id: string;
    location: Location;
    setupCost: number;
    capacity: number;
    /** Output only: whether this facility serves at least one consumer. */
    used?: boolean;
    /** Output only: the cumulative demand of the consumers it serves. */
    usedCapacity?: number;
    /** Output only: how many consumers it serves. */
    consumerCount?: number;
}

export interface Consumer {
    id: string;
    location: Location;
    demand: number;
    facilityId?: string | null;
    /** Output only: the distance to its facility, as the solver measured it. */
    distanceInMeters?: number | null;
}

export interface FacilityPlanInput {
    facilities: Facility[];
    consumers: Consumer[];
}

export interface FacilityPlanOutput {
    consumers: Pick<Consumer, "id" | "facilityId" | "distanceInMeters">[];
    facilities: Pick<Facility, "id" | "used" | "usedCapacity" | "consumerCount">[];
}

/** What every page reads: the input with the solver's decisions folded onto its consumers and facilities. */
export type FacilityPlan = FacilityPlanInput;

/**
 * The output only carries which facility serves each consumer and the load
 * that puts on each facility, not the problem itself, so it is folded back
 * onto the input before anything is drawn. Called with no output before the
 * first solve.
 */
export function mergePlan(input: FacilityPlanInput, output: FacilityPlanOutput | undefined): FacilityPlan {
    const solvedConsumers = indexBy(output?.consumers ?? [], (consumer) => consumer.id);
    const solvedFacilities = indexBy(output?.facilities ?? [], (facility) => facility.id);
    return {
        ...input,
        consumers: (input?.consumers ?? []).map((consumer) => {
            const solved = solvedConsumers.get(consumer.id);
            return solved
                ? { ...consumer, facilityId: solved.facilityId, distanceInMeters: solved.distanceInMeters }
                : consumer;
        }),
        facilities: (input?.facilities ?? []).map((facility) => {
            const solved = solvedFacilities.get(facility.id);
            return solved
                ? {
                      ...facility,
                      used: solved.used,
                      usedCapacity: solved.usedCapacity,
                      consumerCount: solved.consumerCount,
                  }
                : facility;
        }),
    };
}

export function usedCapacityOf(facility: Facility): number {
    return facility.usedCapacity ?? 0;
}

export function isUsed(facility: Facility): boolean {
    return facility.used ?? usedCapacityOf(facility) > 0;
}

/**
 * One palette colour per facility, in input order, so a facility keeps its
 * colour across solves. With more facilities than palette colours they wrap.
 */
export function facilityColors(facilities: Facility[]): Map<string, string> {
    return new Map(facilities.map((facility, i) => [facility.id, `var(--viz-cat-${(i % VIZ_CATEGORY_COUNT) + 1})`]));
}

// Mirrors the map service's local (haversine) fallback that backs Location.getDistanceTo(...) in the solver model.
const EARTH_RADIUS_IN_METERS = 6371000;

export function distanceInMeters(from: Location, to: Location): number {
    const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
    const latitudeDiff = toRadians(to.latitude - from.latitude);
    const longitudeDiff = toRadians(to.longitude - from.longitude);
    const a =
        Math.sin(latitudeDiff / 2) ** 2 +
        Math.cos(toRadians(from.latitude)) * Math.cos(toRadians(to.latitude)) * Math.sin(longitudeDiff / 2) ** 2;
    return Math.round(2 * EARTH_RADIUS_IN_METERS * Math.asin(Math.sqrt(a)));
}

export interface PlanSummary {
    usedFacilities: number;
    totalFacilities: number;
    setupCost: number;
    /** The setup cost of the used facilities, as a percentage of opening every facility (one decimal). */
    setupCostPercentage: number;
    totalDistanceInMeters: number;
    assignedConsumers: number;
    unassignedConsumers: number;
}

/** The plan summary the old page showed: facilities used, their setup cost and the total consumer distance. */
export function summarize(plan: FacilityPlan): PlanSummary {
    const used = plan.facilities.filter(isUsed);
    const setupCost = used.reduce((total, facility) => total + facility.setupCost, 0);
    const potentialCost = plan.facilities.reduce((total, facility) => total + facility.setupCost, 0);
    const facilityById = indexBy(plan.facilities, (facility) => facility.id);
    let totalDistanceInMeters = 0;
    let assignedConsumers = 0;
    for (const consumer of plan.consumers) {
        const facility = consumer.facilityId == null ? undefined : facilityById.get(consumer.facilityId);
        if (!facility) continue;
        assignedConsumers++;
        totalDistanceInMeters += consumer.distanceInMeters ?? distanceInMeters(consumer.location, facility.location);
    }
    return {
        usedFacilities: used.length,
        totalFacilities: plan.facilities.length,
        setupCost,
        setupCostPercentage: potentialCost === 0 ? 0 : Math.round((setupCost * 1000) / potentialCost) / 10,
        totalDistanceInMeters,
        assignedConsumers,
        unassignedConsumers: plan.consumers.length - assignedConsumers,
    };
}

const costFormat = (notation: "compact" | "standard") =>
    new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 1,
        minimumFractionDigits: 1,
        notation,
    });
const SHORT_COST_FORMAT = costFormat("compact");
const LONG_COST_FORMAT = costFormat("standard");

export function formatCost(cost: number, short = false): string {
    return (short ? SHORT_COST_FORMAT : LONG_COST_FORMAT).format(cost);
}

export function formatDistance(meters: number): string {
    return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(meters < 10000 ? 1 : 0)} km`;
}
