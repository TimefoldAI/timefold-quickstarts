import { formatIsoTime, timeZoneOffsetOf } from "@timefoldai/viz-core";
import { useDataSet } from "@timefoldai/viz-platform";
import {
    Badge,
    DataGate,
    DataTable,
    type DataTableColumn,
    Readout,
    Timeline,
    type TimelineBandProps,
    type TimelineGroupProps,
    type TimelineItemProps,
    type TimelineLegendEntry,
    TimelineRowHeader,
} from "@timefoldai/viz-react";
import { useMemo } from "react";

import {
    isAssigned,
    isLate,
    type RoutePlan,
    type RoutePlanInput,
    type RoutePlanOutput,
    vehicleLabel,
    type Visit,
} from "./routePlan.ts";
import { planningWindow, TIMELINE_ZOOM } from "./VehiclesPage.tsx";

const LEGEND: TimelineLegendEntry[] = [
    { id: "window", label: "Time window", swatch: "shade", state: "positive" },
    { id: "assigned", label: "Serviced", swatch: "solid", state: "positive" },
    { id: "late", label: "Late", swatch: "solid", state: "negative" },
    { id: "unassigned", label: "Unassigned", swatch: "solid", state: "warning" },
];

/** What a visit's row says about it, in words for the table and the timeline's announcer. */
function visitStatus(visit: Visit): string {
    if (!isAssigned(visit)) return "Unassigned";
    if (visit.startServiceTime == null || visit.departureTime == null) return "Not timed yet";
    return isLate(visit) ? "Late" : "On time";
}

/** Each visit against its time window: when a vehicle services it, or that none does. */
export default function VisitsPage() {
    const { mergedData: plan } = useDataSet<RoutePlanInput, RoutePlanOutput, RoutePlan>();

    const { groups, items, bands } = useMemo(() => {
        if (!plan) return { groups: [], items: [], bands: [] };
        const groups: TimelineGroupProps[] = plan.visits.map((visit, order) => ({
            id: visit.id,
            label: visit.name,
            order,
            children: <TimelineRowHeader label={visit.name} detail={`demand ${visit.demand}`} />,
        }));
        const bands: TimelineBandProps[] = plan.visits.map((visit) => ({
            id: `${visit.id}-window`,
            group: visit.id,
            start: visit.minStartTime,
            end: visit.maxEndTime,
            state: "positive",
        }));
        const items: TimelineItemProps[] = plan.visits.map((visit) => {
            const status = visitStatus(visit);
            const popover = (
                <div className="flex flex-col gap-1">
                    <p className="font-semibold">{visit.name}</p>
                    <p>
                        Window {formatIsoTime(visit.minStartTime)} to {formatIsoTime(visit.maxEndTime)}
                    </p>
                    <p>{isAssigned(visit) ? vehicleLabel(visit.vehicleId!) : "No vehicle"} · {status}</p>
                </div>
            );
            if (status === "On time" || status === "Late") {
                return {
                    id: visit.id,
                    group: visit.id,
                    start: visit.startServiceTime!,
                    end: visit.departureTime!,
                    state: status === "Late" ? "negative" : "positive",
                    label: vehicleLabel(visit.vehicleId!),
                    children: vehicleLabel(visit.vehicleId!),
                    statusLabel: status,
                    popover,
                };
            }
            // On no route, or on one not timed yet: shown at the start of its window, as long as servicing takes.
            const start = Date.parse(visit.minStartTime);
            return {
                id: visit.id,
                group: visit.id,
                start,
                end: start + visit.serviceDurationMinutes * 60_000,
                state: "warning",
                label: status,
                children: status,
                statusLabel: status,
                popover,
            };
        });
        return { groups, items, bands };
    }, [plan]);

    const unassigned = plan?.visits.filter((visit) => !isAssigned(visit)) ?? [];
    const late = plan?.visits.filter(isLate).length ?? 0;

    const columns: DataTableColumn<Visit>[] = [
        { key: "name", header: "Visit", rowHeader: true, cell: (visit) => visit.name },
        { key: "demand", header: "Demand", numeric: true, cell: (visit) => visit.demand },
        { key: "window", header: "Time window", cell: (visit) => `${formatIsoTime(visit.minStartTime)} - ${formatIsoTime(visit.maxEndTime)}` },
        { key: "service", header: "Service", numeric: true, cell: (visit) => `${visit.serviceDurationMinutes} min` },
    ];

    return (
        <DataGate phase={plan === undefined ? "loading" : groups.length === 0 ? "empty" : "ready"}>
            <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center gap-3">
                    <Readout>{plan?.visits.length} visits</Readout>
                    {unassigned.length > 0 && <Badge state="warning">{unassigned.length} unassigned</Badge>}
                    {late > 0 && <Badge state="negative">{late} late</Badge>}
                </div>
                <Timeline
                    aria-label="Visits and their time windows"
                    items={items}
                    bands={bands}
                    groups={groups}
                    legend={LEGEND}
                    options={{ zoom: TIMELINE_ZOOM, timeZoneOffsetSeconds: plan ? timeZoneOffsetOf(plan.startDateTime) : undefined }}
                    defaultVisibleRange={planningWindow(plan)}
                    pageSize={20}
                    searchable
                />
                {unassigned.length > 0 && (
                    <section className="flex flex-col gap-2">
                        <h2>Unassigned visits ({unassigned.length})</h2>
                        <DataTable columns={columns} rows={unassigned} rowKey={(visit) => visit.id} size="sm" />
                    </section>
                )}
            </div>
        </DataGate>
    );
}
