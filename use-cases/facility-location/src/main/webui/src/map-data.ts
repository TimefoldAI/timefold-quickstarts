import { indexBy } from "@timefoldai/viz-core";
import type { LngLatTuple, MapMarkerData, MapRouteData } from "@timefoldai/viz-react";

import { type Consumer, type Facility, type FacilityPlan, facilityColors, isUsed, type Location } from "./plan.ts";

/** A consumer without a facility yet. */
const UNASSIGNED_COLOR = "var(--viz-item-neutral)";

/** What a map marker stands for, handed back to the popover. */
export type MarkerSubject = { type: "facility"; facility: Facility } | { type: "consumer"; consumer: Consumer };

export type PlanMarker = MapMarkerData & { data: MarkerSubject };

export function lngLat(location: Location): LngLatTuple {
    return [location.longitude, location.latitude];
}

/** The marker id of a facility, distinct from any consumer's. */
export function facilityMarkerId(facilityId: string): string {
    return `facility:${facilityId}`;
}

/**
 * The plan on the map. Every facility is a building marker in its own colour,
 * faded while it serves nobody. Every consumer is a dot in the colour of the
 * facility serving it, joined to that facility by a line; facility, consumers
 * and lines share the facility's group, so hovering one lights up the whole
 * catchment area.
 */
export function buildMapData(plan: FacilityPlan | undefined): { markers: PlanMarker[]; routes: MapRouteData[] } {
    const facilities = plan?.facilities ?? [];
    const colors = facilityColors(facilities);
    const facilityById = indexBy(facilities, (facility) => facility.id);

    const facilityMarkers: PlanMarker[] = facilities.map((facility) => ({
        id: facilityMarkerId(facility.id),
        position: lngLat(facility.location),
        kind: "startLocation",
        group: facility.id,
        color: colors.get(facility.id),
        label: facility.id,
        muted: !isUsed(facility),
        data: { type: "facility", facility },
    }));

    const consumerMarkers: PlanMarker[] = [];
    const routes: MapRouteData[] = [];
    for (const consumer of plan?.consumers ?? []) {
        const facility = consumer.facilityId == null ? undefined : facilityById.get(consumer.facilityId);
        consumerMarkers.push({
            id: `consumer:${consumer.id}`,
            position: lngLat(consumer.location),
            kind: "point",
            group: facility?.id,
            color: facility ? colors.get(facility.id) : UNASSIGNED_COLOR,
            label: consumer.id,
            data: { type: "consumer", consumer },
        });
        if (facility) {
            routes.push({
                id: consumer.id,
                group: facility.id,
                path: [lngLat(consumer.location), lngLat(facility.location)],
                color: colors.get(facility.id),
            });
        }
    }

    // Facilities last, so they draw on top of the consumers around them.
    return { markers: [...consumerMarkers, ...facilityMarkers], routes };
}

/** Changes only when the locations do (a new dataset), so a solve never re-frames the map the reader moved. */
export function locationsKey(plan: FacilityPlan | undefined): string {
    return [...(plan?.facilities ?? []), ...(plan?.consumers ?? [])]
        .map((point) => `${point.id}@${point.location.latitude},${point.location.longitude}`)
        .join("|");
}
