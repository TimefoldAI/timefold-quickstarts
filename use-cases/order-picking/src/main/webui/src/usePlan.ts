import { indexBy } from "@timefoldai/viz-core";
import { useDataSet } from "@timefoldai/viz-platform";
import { useMemo } from "react";

import {
    type PickingPlan,
    type PickingPlanInput,
    type PickingPlanOutput,
    type PickTask,
    planColours,
    type PlanColours,
    type Product,
} from "./plan.ts";

export interface PlanData {
    plan: PickingPlan | undefined;
    productById: Map<string, Product>;
    pickTaskById: Map<string, PickTask>;
    colours: PlanColours;
}

/** The merged plan with the lookups and colours every page needs. */
export function usePlan(): PlanData {
    const { mergedData: plan } = useDataSet<PickingPlanInput, PickingPlanOutput, PickingPlan>();
    return useMemo(
        () => ({
            plan,
            productById: indexBy(plan?.products ?? [], (product) => product.id),
            pickTaskById: indexBy(plan?.pickTasks ?? [], (pickTask) => pickTask.id),
            colours: plan ? planColours(plan) : { pickingCarts: new Map(), orders: new Map() },
        }),
        [plan],
    );
}
