import { useDataSet } from "@timefoldai/viz-platform";
import {
    Badge,
    DataGate,
    DataTable,
    type DataTableColumn,
    Readout,
    Segment,
    SegmentBar,
    Swatch,
} from "@timefoldai/viz-react";
import { useMemo } from "react";

import {
    type Facility,
    facilityColors,
    type FacilityPlan,
    type FacilityPlanInput,
    type FacilityPlanOutput,
    formatCost,
    isUsed,
    usedCapacityOf,
} from "./plan.ts";

/** Every candidate facility: whether it is open, how full it is and what it costs to open. */
export default function FacilitiesPage() {
    const { mergedData: plan } = useDataSet<FacilityPlanInput, FacilityPlanOutput, FacilityPlan>();
    const facilities = useMemo(() => plan?.facilities ?? [], [plan]);
    const colors = useMemo(() => facilityColors(facilities), [facilities]);
    const usedCount = facilities.filter(isUsed).length;

    const columns: DataTableColumn<Facility>[] = [
        {
            key: "facility",
            header: "Facility",
            rowHeader: true,
            cell: (facility) => (
                <span className="flex items-center gap-2">
                    <Swatch color={colors.get(facility.id) ?? "var(--viz-item-neutral)"} />
                    {facility.id}
                </span>
            ),
            value: (facility) => facility.id,
        },
        {
            key: "status",
            header: "Status",
            cell: (facility) => (isUsed(facility) ? <Badge state="positive">Open</Badge> : <Badge>Closed</Badge>),
            value: (facility) => (isUsed(facility) ? "Open" : "Closed"),
        },
        {
            key: "usage",
            header: "Usage",
            cell: (facility) => {
                const used = usedCapacityOf(facility);
                const percentage = facility.capacity > 0 ? Math.min(100, (used / facility.capacity) * 100) : 0;
                return (
                    <span className="flex items-center gap-2">
                        <SegmentBar aria-hidden width="8em" size="sm">
                            {percentage > 0 &&
                                (used > facility.capacity ? (
                                    <Segment percentage={percentage} state="negative" />
                                ) : (
                                    <Segment percentage={percentage} />
                                ))}
                            <Segment percentage={100 - percentage} variant="empty" />
                        </SegmentBar>
                        <span className="whitespace-nowrap tabular-nums">
                            {used} / {facility.capacity}
                        </span>
                    </span>
                );
            },
            value: (facility) => usedCapacityOf(facility),
        },
        {
            key: "consumers",
            header: "Consumers",
            numeric: true,
            cell: (facility) => facility.consumerCount ?? 0,
            value: (facility) => facility.consumerCount ?? 0,
        },
        {
            key: "setupCost",
            header: "Setup cost",
            numeric: true,
            cell: (facility) => formatCost(facility.setupCost, true),
            value: (facility) => facility.setupCost,
        },
    ];

    return (
        <DataGate phase={plan === undefined ? "loading" : facilities.length === 0 ? "empty" : "ready"}>
            <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center gap-3">
                    <Readout>
                        {usedCount} of {facilities.length} facilities open
                    </Readout>
                </div>
                <div className="overflow-x-auto">
                    <DataTable columns={columns} rows={facilities} rowKey={(facility) => facility.id} />
                </div>
            </div>
        </DataGate>
    );
}
