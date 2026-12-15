import { indexBy } from "@timefoldai/viz-core";
import { useDataSet } from "@timefoldai/viz-platform";
import {
    Badge,
    DataGate,
    MapView,
    PopoverFactsGrid,
    PopoverHeader,
    Readout,
    Stat,
    Swatch,
} from "@timefoldai/viz-react";
import { useMemo, useState } from "react";

import { buildMapData, locationsKey, type PlanMarker } from "./map-data.ts";
import {
    distanceInMeters,
    type FacilityPlan,
    type FacilityPlanInput,
    type FacilityPlanOutput,
    formatCost,
    formatDistance,
    isUsed,
    summarize,
    usedCapacityOf,
} from "./plan.ts";

/**
 * The plan on the map: which facilities are open, and which consumers each
 * one serves. A plan summary floats over the map's top-right corner, as on the
 * vehicle routing quickstart.
 */
export default function MapPage() {
    const { mergedData: plan } = useDataSet<FacilityPlanInput, FacilityPlanOutput, FacilityPlan>();
    const [selectedMarkerId, setSelectedMarkerId] = useState<string | undefined>();

    const { markers, routes } = useMemo(() => buildMapData(plan), [plan]);
    const fitKey = useMemo(() => locationsKey(plan), [plan]);
    const summary = useMemo(() => (plan ? summarize(plan) : undefined), [plan]);
    // Before the first solve every consumer is unassigned, which is not worth a warning.
    const solved = (plan?.facilities ?? []).some((facility) => facility.used !== undefined);

    return (
        <DataGate phase={plan === undefined ? "loading" : markers.length === 0 ? "empty" : "ready"}>
            <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-3">
                    <Readout>
                        {plan?.facilities.length} facilities · {plan?.consumers.length} consumers
                    </Readout>
                    {solved && summary && summary.unassignedConsumers > 0 && (
                        <Badge state="warning">{summary.unassignedConsumers} unassigned consumers</Badge>
                    )}
                </div>
                {/* On a wide screen the plan summary floats over the map's top-right corner; on a phone it
                    would cover most of the map, so there it sits above the map instead. */}
                <div className="relative flex flex-col gap-3">
                    {summary && (
                        <div className="z-5 rounded-[0.625rem] border border-border bg-background/88 p-3 text-foreground shadow-2 backdrop-blur-[6px] md:absolute md:top-3.5 md:right-3.5">
                            <h2 className="mb-2 text-sm font-semibold">Plan summary</h2>
                            <div className="flex flex-wrap gap-x-5 gap-y-2">
                                <Stat
                                    size="sm"
                                    label="Facilities used"
                                    value={`${summary.usedFacilities} of ${summary.totalFacilities}`}
                                />
                                <Stat
                                    size="sm"
                                    label="Setup cost"
                                    value={`${formatCost(summary.setupCost)} (${summary.setupCostPercentage}%)`}
                                />
                                <Stat size="sm" label="Total distance" value={formatDistance(summary.totalDistanceInMeters)} />
                            </div>
                        </div>
                    )}
                    {/* The app owns the height: only it knows its own chrome. The platform embed sets
                        --viz-map-height to a fixed value, so the iframe never sizes itself from its own height. */}
                    <div className="h-[var(--viz-map-height,calc(100dvh-14rem))] min-h-120">
                        <MapView
                            markers={markers}
                            routes={routes}
                            fitKey={fitKey}
                            selectedMarkerId={selectedMarkerId}
                            onSelectedMarkerIdChange={(id) => setSelectedMarkerId(id ?? undefined)}
                            renderPopover={(marker) => <MarkerPopover marker={marker} plan={plan} />}
                        />
                    </div>
                </div>
            </div>
        </DataGate>
    );
}

function MarkerPopover({ marker, plan }: { marker: PlanMarker; plan: FacilityPlan | undefined }) {
    const subject = marker.data;
    const color = marker.color ?? "var(--viz-item-neutral)";

    if (subject.type === "facility") {
        const { facility } = subject;
        return (
            <div className="flex flex-col gap-2">
                <PopoverHeader leading={<Swatch color={color} />} subtitle={isUsed(facility) ? "Open facility" : "Closed facility"}>
                    {facility.id}
                </PopoverHeader>
                <PopoverFactsGrid
                    facts={[
                        { label: "Usage", value: `${usedCapacityOf(facility)} / ${facility.capacity}` },
                        { label: "Consumers", value: String(facility.consumerCount ?? 0) },
                        { label: "Setup cost", value: formatCost(facility.setupCost) },
                    ]}
                />
            </div>
        );
    }

    const { consumer } = subject;
    const facility = consumer.facilityId
        ? indexBy(plan?.facilities ?? [], (candidate) => candidate.id).get(consumer.facilityId)
        : undefined;
    const distance =
        consumer.distanceInMeters ?? (facility ? distanceInMeters(consumer.location, facility.location) : undefined);
    return (
        <div className="flex flex-col gap-2">
            <PopoverHeader leading={<Swatch color={color} />} subtitle={facility ? `Served by ${facility.id}` : "Unassigned"}>
                {consumer.id}
            </PopoverHeader>
            <PopoverFactsGrid
                facts={[
                    { label: "Demand", value: String(consumer.demand) },
                    ...(distance != null ? [{ label: "Distance", value: formatDistance(distance) }] : []),
                ]}
            />
        </div>
    );
}
