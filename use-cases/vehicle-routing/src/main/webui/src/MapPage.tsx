import { formatIsoTime, indexBy } from "@timefoldai/viz-core";
import { useDataSet, useDataSetLoadState, useFetchWaypoints, type Waypoints } from "@timefoldai/viz-platform";
import {
    Badge,
    Button,
    DataGate,
    DataTable,
    type DataTableColumn,
    type LngLatTuple,
    type MapMarkerData,
    type MapRouteData,
    MapView,
    Readout,
    Segment,
    SegmentBar,
    Swatch,
} from "@timefoldai/viz-react";
import { useEffect, useMemo, useState } from "react";
import { TbMapPinPlus } from "react-icons/tb";

import AddVisitPanel from "./AddVisitPanel.tsx";
import {
    drivingTimeSecondsOf,
    formatDrivingTime,
    isAssigned,
    type Location,
    type RoutePlan,
    type RoutePlanInput,
    type RoutePlanOutput,
    totalDrivingTimeSeconds,
    type Vehicle,
    vehicleColors,
    vehicleLabel,
    type Visit,
} from "./routePlan.ts";

const UNASSIGNED_COLOR = "var(--viz-item-neutral)";
const NEW_VISIT_COLOR = "var(--viz-item-positive)";

type MarkerSubject = { type: "home"; vehicle: Vehicle } | { type: "visit"; visit: Visit } | { type: "new" };

function lngLat(location: Location): LngLatTuple {
    return [location.longitude, location.latitude];
}

/**
 * Road geometry for the solved routes, when the backend serves it: on the Timefold Platform, the
 * Models API answers GET {dataSetPath}/{id}/waypoints for a run with a stored solution, one polyline
 * per vehicle. This quickstart's own backend serves no waypoints (its map service runs locally, see
 * the README), so standalone the map draws straight lines between the stops, as it does whenever
 * waypoints are absent.
 */
function useRoadGeometry(dataSetId: string | undefined, solving: boolean): Map<string, LngLatTuple[]> {
    const fetchWaypoints = useFetchWaypoints();
    const [waypoints, setWaypoints] = useState<{ dataSetId?: string; entries: Waypoints }>({ entries: [] });

    useEffect(() => {
        if (!dataSetId || solving) return;
        const abort = new AbortController();
        fetchWaypoints(abort.signal)
            .then((entries) => setWaypoints({ dataSetId, entries }))
            .catch(() => setWaypoints({ dataSetId, entries: [] }));
        return () => abort.abort();
    }, [dataSetId, solving, fetchWaypoints]);

    return useMemo(() => {
        if (waypoints.dataSetId !== dataSetId || solving) return new Map();
        return new Map(
            waypoints.entries.flatMap((entry) => entry.id && entry.waypoints && entry.waypoints.length > 1
                ? [[entry.id, entry.waypoints.map(([latitude, longitude]) => [longitude, latitude] as LngLatTuple)]]
                : []),
        );
    }, [waypoints, dataSetId, solving]);
}

export default function MapPage() {
    const { mergedData: plan, dataSetId, isDevelopment, isOnPlatform } = useDataSet<RoutePlanInput, RoutePlanOutput, RoutePlan>();
    const { isSolving } = useDataSetLoadState();
    const [selectedMarkerId, setSelectedMarkerId] = useState<string | null>(null);
    const [addingVisit, setAddingVisit] = useState(false);
    const [newVisitLocation, setNewVisitLocation] = useState<Location | null>(null);

    const roads = useRoadGeometry(isOnPlatform ? dataSetId : undefined, isSolving);
    const colors = useMemo(() => vehicleColors(plan?.vehicles ?? []), [plan?.vehicles]);

    const { markers, routes } = useMemo(() => {
        if (!plan) return { markers: [], routes: [] };
        const visitById = indexBy(plan.visits, (visit) => visit.id);
        const sequence = new Map(plan.vehicles.flatMap((vehicle) => vehicle.visitIds.map((id, i) => [id, i + 1] as const)));

        const markers: MapMarkerData[] = [
            ...plan.vehicles.map((vehicle) => ({
                id: `vehicle-${vehicle.id}`,
                position: lngLat(vehicle.homeLocation),
                kind: "startLocation" as const,
                group: vehicle.id,
                color: colors.get(vehicle.id),
                label: `${vehicleLabel(vehicle.id)} home`,
                data: { type: "home", vehicle } satisfies MarkerSubject,
            })),
            ...plan.visits.map((visit) => ({
                id: `visit-${visit.id}`,
                position: lngLat(visit.location),
                kind: isAssigned(visit) ? ("visit" as const) : ("unassigned" as const),
                group: visit.vehicleId ?? undefined,
                color: isAssigned(visit) ? colors.get(visit.vehicleId!) : UNASSIGNED_COLOR,
                sequence: sequence.get(visit.id),
                label: visit.name,
                data: { type: "visit", visit } satisfies MarkerSubject,
            })),
            ...(newVisitLocation
                ? [{
                      id: "new-visit",
                      position: lngLat(newVisitLocation),
                      kind: "point" as const,
                      color: NEW_VISIT_COLOR,
                      label: "New visit",
                      data: { type: "new" } satisfies MarkerSubject,
                  }]
                : []),
        ];

        const routes: MapRouteData[] = plan.vehicles.flatMap((vehicle) => {
            const stops = vehicle.visitIds.flatMap((id) => {
                const visit = visitById.get(id);
                return visit ? [lngLat(visit.location)] : [];
            });
            if (stops.length === 0) return [];
            const home = lngLat(vehicle.homeLocation);
            return [{
                id: vehicle.id,
                group: vehicle.id,
                color: colors.get(vehicle.id),
                path: roads.get(vehicle.id) ?? [home, ...stops, home],
            }];
        });
        return { markers, routes };
    }, [plan, colors, roads, newVisitLocation]);

    // Refit on a new set of locations only, never because a solve changed the routes.
    const fitKey = useMemo(
        () => (plan ? [...plan.vehicles.map((v) => v.id), ...plan.visits.map((v) => `${v.id}@${v.location.latitude},${v.location.longitude}`)].join("|") : ""),
        [plan],
    );

    const unassigned = plan?.visits.filter((visit) => !isAssigned(visit)).length ?? 0;
    // A standalone-only feature: on the Timefold Platform, the plan belongs to the platform's run.
    const canAddVisit = isDevelopment && !isOnPlatform;

    return (
        <DataGate phase={plan === undefined ? "loading" : markers.length === 0 ? "empty" : "ready"}>
            <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-3">
                    <Readout>
                        {plan?.visits.length} visits · {plan?.vehicles.length} vehicles
                    </Readout>
                    <Readout>Total driving time: {plan ? formatDrivingTime(totalDrivingTimeSeconds(plan)) : "?"}</Readout>
                    {unassigned > 0 && <Badge state="warning">{unassigned} unassigned</Badge>}
                    {canAddVisit && (
                        <Button
                            className="ms-auto"
                            variant="outline"
                            leadingIcon={TbMapPinPlus}
                            disabled={isSolving}
                            title={isSolving ? "A visit cannot be added while solving is in progress." : undefined}
                            onClick={() => setAddingVisit(true)}
                        >
                            Add visit
                        </Button>
                    )}
                </div>
                <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_26rem]">
                    <div className="relative h-[var(--viz-map-height,calc(100dvh-14rem))] min-h-96">
                        <MapView
                            markers={markers}
                            routes={routes}
                            fitKey={fitKey}
                            selectedMarkerId={selectedMarkerId}
                            onSelectedMarkerIdChange={setSelectedMarkerId}
                            renderPopover={(marker) => <MarkerPopover marker={marker} />}
                        />
                    </div>
                    {plan && <VehicleSummary vehicles={plan.vehicles} colors={colors} />}
                </div>
            </div>
            {canAddVisit && plan && (
                <AddVisitPanel
                    open={addingVisit}
                    onOpenChange={(open) => {
                        setAddingVisit(open);
                        if (!open) setNewVisitLocation(null);
                    }}
                    plan={plan}
                    onLocationChange={setNewVisitLocation}
                />
            )}
        </DataGate>
    );
}

function VehicleSummary({ vehicles, colors }: { vehicles: Vehicle[]; colors: Map<string, string> }) {
    const columns: DataTableColumn<Vehicle>[] = [
        {
            key: "vehicle",
            header: "Vehicle",
            rowHeader: true,
            value: (vehicle) => vehicleLabel(vehicle.id),
            cell: (vehicle) => (
                <span className="inline-flex items-center gap-2 whitespace-nowrap">
                    <Swatch color={colors.get(vehicle.id) ?? UNASSIGNED_COLOR} />
                    {vehicleLabel(vehicle.id)}
                </span>
            ),
        },
        {
            key: "load",
            header: "Load",
            value: (vehicle) => `${vehicle.totalDemand}/${vehicle.capacity}`,
            cell: (vehicle) => <LoadBar vehicle={vehicle} />,
        },
        { key: "stops", header: "Visits", numeric: true, cell: (vehicle) => vehicle.visitIds.length },
        { key: "driving", header: "Driving time", numeric: true, cell: (vehicle) => formatDrivingTime(drivingTimeSecondsOf(vehicle)) },
    ];
    return (
        <section className="flex flex-col gap-2">
            <h2>Vehicles</h2>
            <DataTable columns={columns} rows={vehicles} rowKey={(vehicle) => vehicle.id} size="sm" />
        </section>
    );
}

/** Total cargo against capacity, red when the vehicle is overloaded. */
export function LoadBar({ vehicle }: { vehicle: Vehicle }) {
    const share = vehicle.capacity === 0 ? 0 : vehicle.totalDemand / vehicle.capacity;
    return (
        <span className="inline-flex items-center gap-2 whitespace-nowrap">
            <SegmentBar aria-hidden width="5em" size="sm">
                {share > 1 ? <Segment percentage={100} state="negative" /> : <Segment percentage={share * 100} />}
            </SegmentBar>
            <span className="tabular-nums">
                {vehicle.totalDemand}/{vehicle.capacity}
            </span>
        </span>
    );
}

function MarkerPopover({ marker }: { marker: MapMarkerData }) {
    const subject = marker.data as MarkerSubject | undefined;
    if (!subject || subject.type === "new") return <p>{marker.label}</p>;
    if (subject.type === "home") {
        const { vehicle } = subject;
        return (
            <div className="flex flex-col gap-1">
                <p className="font-semibold">{vehicleLabel(vehicle.id)}</p>
                <p>Home location, departing at {formatIsoTime(vehicle.departureTime)}.</p>
                <p>
                    Load {vehicle.totalDemand}/{vehicle.capacity} · {vehicle.visitIds.length} visits
                </p>
            </div>
        );
    }
    const { visit } = subject;
    return (
        <div className="flex flex-col gap-1">
            <p className="font-semibold">{visit.name}</p>
            <p>Demand: {visit.demand}</p>
            <p>
                Available from {formatIsoTime(visit.minStartTime)} to {formatIsoTime(visit.maxEndTime)}.
            </p>
            <p>
                {!isAssigned(visit)
                    ? "Not assigned to a vehicle."
                    : visit.arrivalTime == null
                      ? `On ${vehicleLabel(visit.vehicleId!)}'s route, at a time that is not computed yet.`
                      : `${vehicleLabel(visit.vehicleId!)} arrives at ${formatIsoTime(visit.arrivalTime)}.`}
            </p>
        </div>
    );
}
