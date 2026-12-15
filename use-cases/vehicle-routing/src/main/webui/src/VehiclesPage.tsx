import { formatIsoTime, timeZoneOffsetOf } from "@timefoldai/viz-core";
import { useDataSet } from "@timefoldai/viz-platform";
import {
    Badge,
    DataGate,
    Readout,
    Swatch,
    Timeline,
    type TimelineBandProps,
    type TimelineGroupProps,
    type TimelineItemProps,
    type TimelineLegendEntry,
    TimelineRowHeader,
} from "@timefoldai/viz-react";
import { useMemo } from "react";

import {
    drivingTimeSecondsOf,
    formatDrivingTime,
    isAssigned,
    type RoutePlan,
    type RoutePlanInput,
    type RoutePlanOutput,
    vehicleColors,
    vehicleLabel,
    vehicleLegs,
} from "./routePlan.ts";

const LEGEND: TimelineLegendEntry[] = [
    { id: "travel", label: "Travel", swatch: "shade", state: "neutral" },
    { id: "wait", label: "Wait", swatch: "solid", variant: "waiting" },
    { id: "service", label: "Service", swatch: "solid", state: "positive" },
    { id: "late", label: "Late", swatch: "solid", state: "negative" },
];

const HOUR = 60 * 60 * 1000;
export const TIMELINE_ZOOM = { min: HOUR, max: 24 * HOUR };

/** The planning window the timelines open on. */
export function planningWindow(plan: RoutePlan | undefined) {
    if (!plan) return undefined;
    const start = Date.parse(plan.startDateTime);
    const end = Date.parse(plan.endDateTime);
    return end > start ? { start, end } : undefined;
}

/** Each vehicle's day: the drive to every stop, any wait before the visit is ready, and the service itself. */
export default function VehiclesPage() {
    const { mergedData: plan } = useDataSet<RoutePlanInput, RoutePlanOutput, RoutePlan>();

    const { groups, items, bands, timed } = useMemo(() => {
        if (!plan) return { groups: [], items: [], bands: [], timed: false };
        const colors = vehicleColors(plan.vehicles);
        const groups: TimelineGroupProps[] = plan.vehicles.map((vehicle, order) => {
            const share = vehicle.capacity === 0 ? 0 : vehicle.totalDemand / vehicle.capacity;
            return {
                id: vehicle.id,
                label: vehicleLabel(vehicle.id),
                order,
                children: (
                    <TimelineRowHeader
                        label={vehicleLabel(vehicle.id)}
                        note={`${vehicle.visitIds.length} visits · ${formatDrivingTime(drivingTimeSecondsOf(vehicle))} driving`}
                        metric={`${vehicle.totalDemand}/${vehicle.capacity}`}
                        load={[share > 1
                            ? { id: "load", share: 1, state: "negative" }
                            : { id: "load", share }]}
                        leading={<Swatch color={colors.get(vehicle.id)!} />}
                    />
                ),
            };
        });

        const legs = vehicleLegs(plan);
        const items: TimelineItemProps[] = legs.filter((leg) => leg.kind !== "travel").map((leg) => {
            const visit = leg.visit!;
            const popover = (
                <div className="flex flex-col gap-1">
                    <p className="font-semibold">{visit.name}</p>
                    <p>
                        Window {formatIsoTime(visit.minStartTime)} to {formatIsoTime(visit.maxEndTime)}
                    </p>
                    {visit.arrivalTime && <p>Arrives {formatIsoTime(visit.arrivalTime)}</p>}
                    {visit.startServiceTime && visit.departureTime && (
                        <p>
                            Serviced {formatIsoTime(visit.startServiceTime)} to {formatIsoTime(visit.departureTime)}
                        </p>
                    )}
                    <p>Demand {visit.demand}</p>
                </div>
            );
            return leg.kind === "wait"
                ? { id: leg.id, group: leg.vehicleId, start: leg.start, end: leg.end, variant: "waiting", label: "Wait", statusLabel: "waiting", popover, children: "Wait" }
                : {
                      id: leg.id,
                      group: leg.vehicleId,
                      start: leg.start,
                      end: leg.end,
                      state: leg.late ? "negative" : "positive",
                      label: visit.name,
                      children: visit.name,
                      statusLabel: leg.late ? "late" : "on time",
                      popover,
                  };
        });
        // Driving is time spent between stops rather than work at one: a shade behind the row, with a
        // thin strip on top whose card says where the vehicle is driving to.
        const bands: TimelineBandProps[] = legs.filter((leg) => leg.kind === "travel").flatMap((leg) => {
            const minutes = Math.round((Number(new Date(leg.end)) - Number(new Date(leg.start))) / 60000);
            const reason = `Driving ${minutes} min to ${leg.visit ? leg.visit.name : "the home location"}`;
            return [
                { id: leg.id, group: leg.vehicleId, start: leg.start, end: leg.end, state: "neutral" as const, fill: "shade" as const },
                { id: `${leg.id}-strip`, group: leg.vehicleId, start: leg.start, end: leg.end, state: "neutral" as const, fill: "strip" as const, popover: reason },
            ];
        });
        return { groups, items, bands, timed: legs.length > 0 };
    }, [plan]);

    const unassigned = plan?.visits.filter((visit) => !isAssigned(visit)).length ?? 0;
    const lateCount = plan?.visits.filter((visit) => visit.departureTime && Date.parse(visit.departureTime) > Date.parse(visit.maxEndTime)).length ?? 0;

    return (
        <DataGate phase={plan === undefined ? "loading" : groups.length === 0 ? "empty" : "ready"}>
            <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center gap-3">
                    <Readout>{plan?.vehicles.length} vehicles</Readout>
                    {!timed && <Readout>Solve to see each vehicle's day</Readout>}
                    {unassigned > 0 && <Badge state="warning">{unassigned} unassigned</Badge>}
                    {lateCount > 0 && <Badge state="negative">{lateCount} late</Badge>}
                </div>
                <Timeline
                    aria-label="Routes by vehicle"
                    items={items}
                    bands={bands}
                    groups={groups}
                    legend={LEGEND}
                    options={{ zoom: TIMELINE_ZOOM, timeZoneOffsetSeconds: plan ? timeZoneOffsetOf(plan.startDateTime) : undefined }}
                    defaultVisibleRange={planningWindow(plan)}
                    pageSize={15}
                />
            </div>
        </DataGate>
    );
}
