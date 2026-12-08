import { indexBy, VIZ_CATEGORY_COUNT } from "@timefoldai/viz-core";

// The Models API contract, mirroring the DTOs in org.acme.vehiclerouting.dto.

export interface Location {
    latitude: number;
    longitude: number;
}

export interface VehicleInput {
    id: string;
    capacity: number;
    homeLocation: Location;
    /** ISO-8601 date-time with an offset. */
    departureTime: string;
    /** The route, in the order the vehicle services it. A visit on no route is unassigned. */
    visitIds?: string[];
}

export interface VisitInput {
    id: string;
    name: string;
    location: Location;
    demand: number;
    minStartTime: string;
    maxEndTime: string;
    serviceDurationMinutes: number;
}

export interface RoutePlanInput {
    startDateTime: string;
    endDateTime: string;
    vehicles: VehicleInput[];
    visits: VisitInput[];
}

export interface VehicleOutput {
    id: string;
    visitIds: string[];
    totalDemand?: number | null;
    totalDrivingTimeSeconds?: number | null;
    arrivalTime?: string | null;
}

export interface VisitOutput {
    id: string;
    vehicleId?: string | null;
    arrivalTime?: string | null;
    startServiceTime?: string | null;
    departureTime?: string | null;
    drivingTimeSecondsFromPreviousStandstill?: number | null;
}

export interface RoutePlanOutput {
    vehicles: VehicleOutput[];
    visits: VisitOutput[];
}

/** A vehicle with its route and, once solved, how long it drives and when it is back home. */
export interface Vehicle extends VehicleInput {
    visitIds: string[];
    totalDemand: number;
    totalDrivingTimeSeconds?: number | null;
    arrivalTime?: string | null;
}

/** A visit with the vehicle on whose route it is and, once solved, when it is serviced. */
export interface Visit extends VisitInput {
    vehicleId?: string | null;
    arrivalTime?: string | null;
    startServiceTime?: string | null;
    departureTime?: string | null;
    drivingTimeSecondsFromPreviousStandstill?: number | null;
}

/** What every page reads: the input with the solver's routes and times folded onto it. */
export interface RoutePlan extends Omit<RoutePlanInput, "vehicles" | "visits"> {
    vehicles: Vehicle[];
    visits: Visit[];
}

/**
 * The output only carries the routes and their times, not the problem itself, so it is folded back onto
 * the input before anything is drawn. As in VehicleRoutePlanModelConvertor, the route lists are the
 * assignment: a visit's vehicle is the vehicle whose route lists it, before a solve as well as after.
 * Called with no output before the first solve.
 */
export function mergeRoutePlan(input: RoutePlanInput, output: RoutePlanOutput | undefined): RoutePlan {
    const routes = indexBy(output?.vehicles ?? [], (vehicle) => vehicle.id);
    const timings = indexBy(output?.visits ?? [], (visit) => visit.id);
    const demands = new Map((input?.visits ?? []).map((visit) => [visit.id, visit.demand]));

    const vehicles: Vehicle[] = (input?.vehicles ?? []).map((vehicle) => {
        const route = routes.get(vehicle.id);
        const visitIds = route?.visitIds ?? vehicle.visitIds ?? [];
        return {
            ...vehicle,
            visitIds,
            // A plain sum of the route's demands, so it is exact before a solve too.
            totalDemand: route?.totalDemand ?? visitIds.reduce((sum, id) => sum + (demands.get(id) ?? 0), 0),
            totalDrivingTimeSeconds: route?.totalDrivingTimeSeconds,
            arrivalTime: route?.arrivalTime,
        };
    });

    const vehicleIdByVisitId = new Map<string, string>();
    for (const vehicle of vehicles) {
        for (const visitId of vehicle.visitIds) vehicleIdByVisitId.set(visitId, vehicle.id);
    }

    const visits: Visit[] = (input?.visits ?? []).map((visit) => {
        const timing = timings.get(visit.id);
        return {
            ...visit,
            vehicleId: vehicleIdByVisitId.get(visit.id) ?? null,
            arrivalTime: timing?.arrivalTime,
            startServiceTime: timing?.startServiceTime,
            departureTime: timing?.departureTime,
            drivingTimeSecondsFromPreviousStandstill: timing?.drivingTimeSecondsFromPreviousStandstill,
        };
    });

    return { ...input, vehicles, visits };
}

export function isAssigned(visit: Visit): boolean {
    return visit.vehicleId != null;
}

/**
 * Mirrors Visit.isServiceFinishedAfterMaxEndTime(): servicing starts when the window opens at the
 * earliest, so a visit is late exactly when the vehicle departs past the end of its window.
 */
export function isLate(visit: Visit): boolean {
    return visit.departureTime != null && Date.parse(visit.departureTime) > Date.parse(visit.maxEndTime);
}

/** A vehicle without visits drives no time; one whose route is not timed (yet) has an unknown driving time. */
export function drivingTimeSecondsOf(vehicle: Vehicle): number | null {
    return vehicle.visitIds.length === 0 ? 0 : (vehicle.totalDrivingTimeSeconds ?? null);
}

/** The whole fleet's driving time; one unknown route makes it unknown too, rather than quietly too low. */
export function totalDrivingTimeSeconds(plan: RoutePlan): number | null {
    let total = 0;
    for (const vehicle of plan.vehicles) {
        const seconds = drivingTimeSecondsOf(vehicle);
        if (seconds == null) return null;
        total += seconds;
    }
    return total;
}

export function formatDrivingTime(seconds: number | null | undefined): string {
    if (seconds == null) return "?";
    return `${Math.floor(seconds / 3600)}h ${Math.round((seconds % 3600) / 60)}m`;
}

/**
 * One palette colour per vehicle, in dataset order, so a vehicle keeps its colour on the map and on
 * both timelines, and up to VIZ_CATEGORY_COUNT vehicles never share one.
 */
export function vehicleColors(vehicles: Pick<Vehicle, "id">[]): Map<string, string> {
    return new Map(vehicles.map((vehicle, i) => [vehicle.id, `var(--viz-cat-${(i % VIZ_CATEGORY_COUNT) + 1})`]));
}

export function vehicleLabel(vehicleId: string): string {
    return `Vehicle ${vehicleId}`;
}

/** One stretch of a vehicle's day, for the "By vehicle" timeline. */
export interface VehicleLeg {
    id: string;
    vehicleId: string;
    kind: "travel" | "wait" | "service";
    start: string | number;
    end: string | number;
    /** The visit this leg leads to or services; absent for the drive back home. */
    visit?: Visit;
    late?: boolean;
}

/**
 * Every vehicle's day as travel, wait and service legs, from the times the solver reported. A visit
 * without times (unassigned, or on a route not timed yet) contributes nothing.
 */
export function vehicleLegs(plan: RoutePlan): VehicleLeg[] {
    const legs: VehicleLeg[] = [];
    for (const visit of plan.visits) {
        if (!isAssigned(visit)) continue;
        const vehicleId = visit.vehicleId!;
        if (visit.arrivalTime != null && visit.drivingTimeSecondsFromPreviousStandstill != null) {
            const arrival = Date.parse(visit.arrivalTime);
            legs.push({
                id: `${visit.id}-travel`,
                vehicleId,
                kind: "travel",
                start: arrival - visit.drivingTimeSecondsFromPreviousStandstill * 1000,
                end: arrival,
                visit,
            });
        }
        if (visit.arrivalTime != null && visit.startServiceTime != null
            && Date.parse(visit.arrivalTime) < Date.parse(visit.startServiceTime)) {
            legs.push({ id: `${visit.id}-wait`, vehicleId, kind: "wait", start: visit.arrivalTime, end: visit.startServiceTime, visit });
        }
        if (visit.startServiceTime != null && visit.departureTime != null) {
            legs.push({
                id: `${visit.id}-service`,
                vehicleId,
                kind: "service",
                start: visit.startServiceTime,
                end: visit.departureTime,
                visit,
                late: isLate(visit),
            });
        }
    }
    // The drive home, which no visit carries: from the last stop's departure to the vehicle's arrival.
    const visitById = indexBy(plan.visits, (visit) => visit.id);
    for (const vehicle of plan.vehicles) {
        const last = visitById.get(vehicle.visitIds[vehicle.visitIds.length - 1] ?? "");
        if (last?.departureTime != null && vehicle.arrivalTime != null) {
            legs.push({ id: `${vehicle.id}-home`, vehicleId: vehicle.id, kind: "travel", start: last.departureTime, end: vehicle.arrivalTime });
        }
    }
    return legs;
}

// ── Recommended assignments ──
// A visit that is not in the plan yet, and where the solver would best fit it, through this model's
// own POST /route-plans/recommendation endpoint (VehicleRoutePlanRecommendationResource).

export interface VehicleProposition {
    vehicleId: string;
    index: number;
}

export interface ConstraintDiff {
    name: string;
    weight?: string | null;
    score?: string | null;
    matchCount: number;
    matches?: { score?: string | null; justification?: { description?: string | null } | null }[] | null;
}

export interface Recommendation {
    /** Null: the visit is better left unassigned. */
    proposition: VehicleProposition | null;
    scoreAnalysisDiff: { score?: string | null; constraints: ConstraintDiff[] };
}

/**
 * The id a new visit gets: one past the highest of the plan's ids when those are all numbers, as the
 * demo datasets' are, and a timestamp otherwise; either way an id no other visit carries.
 */
export function nextVisitId(visits: Pick<VisitInput, "id">[], now: number = Date.now()): string {
    const numeric = visits.map((visit) => Number(visit.id)).filter((id) => Number.isInteger(id));
    return numeric.length > 0 && numeric.length === visits.length ? String(Math.max(...numeric) + 1) : `visit-${now}`;
}

/** The plan on screen stripped back to exactly the model input, so no solver output is sent as input. */
export function toModelInput(plan: RoutePlan, extraVisit?: VisitInput): RoutePlanInput {
    return {
        startDateTime: plan.startDateTime,
        endDateTime: plan.endDateTime,
        vehicles: plan.vehicles.map((vehicle) => ({
            id: vehicle.id,
            capacity: vehicle.capacity,
            homeLocation: vehicle.homeLocation,
            departureTime: vehicle.departureTime,
            visitIds: vehicle.visitIds,
        })),
        visits: [
            ...plan.visits.map((visit) => ({
                id: visit.id,
                name: visit.name,
                location: visit.location,
                demand: visit.demand,
                minStartTime: visit.minStartTime,
                maxEndTime: visit.maxEndTime,
                serviceDurationMinutes: visit.serviceDurationMinutes,
            })),
            ...(extraVisit ? [extraVisit] : []),
        ],
    };
}

/**
 * Applies a recommendation without a server: the route list *is* the assignment, so the visit is
 * spliced into it. Returns the new model input, and an output that keeps every time the edit leaves
 * valid: the stops before the insertion point are reached as before, while those from it onwards,
 * and the vehicle's driving time and return, come from the map service's travel times and are cleared.
 */
export function applyRecommendation(
    plan: RoutePlan,
    visit: VisitInput,
    proposition: VehicleProposition | null,
): { input: RoutePlanInput; output: RoutePlanOutput } {
    const edited: RoutePlan = {
        ...plan,
        vehicles: plan.vehicles.map((vehicle) => {
            if (vehicle.id !== proposition?.vehicleId) return vehicle;
            const visitIds = [...vehicle.visitIds];
            visitIds.splice(proposition.index, 0, visit.id);
            return {
                ...vehicle,
                visitIds,
                totalDemand: vehicle.totalDemand + visit.demand,
                totalDrivingTimeSeconds: null,
                arrivalTime: null,
            };
        }),
        visits: [...plan.visits, { ...visit, vehicleId: proposition?.vehicleId ?? null }],
    };
    const shifted = new Set(
        proposition ? edited.vehicles.find((vehicle) => vehicle.id === proposition.vehicleId)?.visitIds.slice(proposition.index) : [],
    );
    return {
        input: toModelInput(edited),
        output: {
            vehicles: edited.vehicles.map((vehicle) => ({
                id: vehicle.id,
                visitIds: vehicle.visitIds,
                totalDemand: vehicle.totalDemand,
                totalDrivingTimeSeconds: vehicle.totalDrivingTimeSeconds,
                arrivalTime: vehicle.arrivalTime,
            })),
            visits: edited.visits.map((candidate) => shifted.has(candidate.id)
                ? { id: candidate.id, vehicleId: candidate.vehicleId }
                : {
                      id: candidate.id,
                      vehicleId: candidate.vehicleId,
                      arrivalTime: candidate.arrivalTime,
                      startServiceTime: candidate.startServiceTime,
                      departureTime: candidate.departureTime,
                      drivingTimeSecondsFromPreviousStandstill: candidate.drivingTimeSecondsFromPreviousStandstill,
                  }),
        },
    };
}

/** The centre of every location in the plan: where a new visit starts out before it is moved. */
export function planCenter(plan: RoutePlan): Location {
    const points = [...plan.vehicles.map((vehicle) => vehicle.homeLocation), ...plan.visits.map((visit) => visit.location)];
    if (points.length === 0) return { latitude: 0, longitude: 0 };
    const sum = points.reduce((acc, point) => ({ latitude: acc.latitude + point.latitude, longitude: acc.longitude + point.longitude }), { latitude: 0, longitude: 0 });
    return { latitude: sum.latitude / points.length, longitude: sum.longitude / points.length };
}

/**
 * `<input type="datetime-local">` speaks local date-times without an offset, the model ISO-8601 with
 * one: these convert using the plan's own offset, so a visit added here lands in the plan's offset.
 */
export function toLocalDateTimeInput(offsetDateTime: string): string {
    return offsetDateTime.slice(0, 16);
}

export function toOffsetDateTime(localDateTime: string, offsetSource: string): string {
    const offset = /([+-]\d{2}:\d{2}|Z)$/.exec(offsetSource)?.[1] ?? "Z";
    const withSeconds = localDateTime.length === 16 ? `${localDateTime}:00` : localDateTime;
    return `${withSeconds}${offset}`;
}
