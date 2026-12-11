import { DataGate, DataTable, type DataTableColumn } from "@timefoldai/viz-react";
import { useMemo } from "react";

import { type PickTask, unassignedPickTasks } from "./plan.ts";
import { locationOf, PlanSummary } from "./PlanPage.tsx";
import { usePlan } from "./usePlan.ts";

/** The pick tasks no picking cart picks yet. */
export default function UnassignedPage() {
    const { plan, productById } = usePlan();
    const unassigned = useMemo(() => (plan ? unassignedPickTasks(plan) : []), [plan]);

    const columns: DataTableColumn<PickTask>[] = [
        { key: "pickTask", header: "Pick task", rowHeader: true, cell: (pickTask) => pickTask.id },
        { key: "order", header: "Order", cell: (pickTask) => pickTask.orderId },
        { key: "product", header: "Product", cell: (pickTask) => productById.get(pickTask.productId)?.name ?? pickTask.productId },
        { key: "location", header: "Location", cell: (pickTask) => locationOf(productById.get(pickTask.productId)) },
        { key: "volume", header: "Volume", numeric: true, cell: (pickTask) => productById.get(pickTask.productId)?.volume ?? "-" },
    ];

    return (
        <DataGate phase={plan === undefined ? "loading" : "ready"}>
            <div className="flex flex-col gap-4">
                <PlanSummary unassignedCount={unassigned.length} />
                {unassigned.length === 0 ? (
                    <p className="text-viz-muted">Every pick task is on a picking cart.</p>
                ) : (
                    <div className="overflow-x-auto">
                        <DataTable columns={columns} rows={unassigned} rowKey={(pickTask) => pickTask.id} />
                    </div>
                )}
            </div>
        </DataGate>
    );
}
