import { indexBy, VIZ_CATEGORY_COUNT, type VizCategory } from "@timefoldai/viz-core";

// The Models API contract, mirroring the DTOs in org.acme.orderpicking.dto.

export type RackSide = "LEFT" | "RIGHT";

export interface WarehouseLocation {
    /** Column letter followed by row number, from A1 to E3. */
    rackId: string;
    side: RackSide;
    /** From 0 at the top of the rack to 10 at the bottom; a bay is one meter long. */
    bay: number;
}

export interface Product {
    id: string;
    name: string;
    /** In cm³. */
    volume: number;
    location: WarehouseLocation;
}

export interface PickTask {
    id: string;
    orderId: string;
    productId: string;
}

export interface PickingCart {
    id: string;
    bucketCount: number;
    /** Volume of each bucket in cm³. */
    bucketCapacity: number;
    location: WarehouseLocation;
    /** The pick tasks in the order the picking cart picks them. */
    pickTaskIds?: string[] | null;
    /** In meters; only known once solved. */
    travelDistance?: number | null;
}

export interface PickingPlanInput {
    products: Product[];
    pickTasks: PickTask[];
    pickingCarts: PickingCart[];
}

export interface PickingPlanOutput {
    pickingCarts: Pick<PickingCart, "id" | "pickTaskIds" | "travelDistance">[];
}

/** What every page reads: the input with each picking cart's solved path and distance folded onto it. */
export type PickingPlan = PickingPlanInput;

/**
 * The output only carries each picking cart's path and travel distance, not
 * the products and pick tasks, so it is folded back onto the input before
 * anything is drawn. Called with no output before the first solve.
 */
export function mergePickingPlan(input: PickingPlanInput, output: PickingPlanOutput | undefined): PickingPlan {
    const solvedById = indexBy(output?.pickingCarts ?? [], (pickingCart) => pickingCart.id);
    return {
        ...input,
        pickingCarts: (input?.pickingCarts ?? []).map((pickingCart) => {
            const solved = solvedById.get(pickingCart.id);
            return solved
                ? { ...pickingCart, pickTaskIds: solved.pickTaskIds ?? [], travelDistance: solved.travelDistance }
                : pickingCart;
        }),
    };
}

export function pickTaskIdsOf(pickingCart: PickingCart): string[] {
    return pickingCart.pickTaskIds ?? [];
}

export function formatDistance(distance: number | null | undefined): string {
    return distance == null ? "-" : `${distance} m`;
}

export function formatLocation(location: WarehouseLocation): string {
    return `${location.rackId} ${location.side.toLowerCase()} bay ${location.bay}`;
}

/** The number of distinct orders the pick tasks belong to. */
export function orderCount(plan: PickingPlan): number {
    return new Set(plan.pickTasks.map((pickTask) => pickTask.orderId)).size;
}

export function unassignedPickTasks(plan: PickingPlan): PickTask[] {
    const assigned = new Set(plan.pickingCarts.flatMap(pickTaskIdsOf));
    return plan.pickTasks.filter((pickTask) => !assigned.has(pickTask.id));
}

/** For every order, the picking carts that pick at least one of its items. */
export function pickingCartIdsByOrderId(plan: PickingPlan): Map<string, Set<string>> {
    const orderIdByPickTaskId = new Map(plan.pickTasks.map((pickTask) => [pickTask.id, pickTask.orderId]));
    const result = new Map<string, Set<string>>();
    for (const pickingCart of plan.pickingCarts) {
        for (const pickTaskId of pickTaskIdsOf(pickingCart)) {
            const orderId = orderIdByPickTaskId.get(pickTaskId);
            if (orderId === undefined) continue;
            result.set(orderId, (result.get(orderId) ?? new Set()).add(pickingCart.id));
        }
    }
    return result;
}

export interface PlanColours {
    pickingCarts: Map<string, VizCategory>;
    orders: Map<string, VizCategory>;
}

/**
 * Palette colours handed out to the picking carts first, in their input order,
 * then to the orders in alphabetical order, so a picking cart keeps its colour
 * while orders move between picking carts, and up to VIZ_CATEGORY_COUNT
 * entities never share one.
 */
export function planColours(plan: PickingPlan): PlanColours {
    const category = (i: number) => ((i % VIZ_CATEGORY_COUNT) + 1) as VizCategory;
    const pickingCartIds = plan.pickingCarts.map((pickingCart) => pickingCart.id);
    const orderIds = [...new Set(plan.pickTasks.map((pickTask) => pickTask.orderId))].sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true }),
    );
    return {
        pickingCarts: new Map(pickingCartIds.map((id, i) => [id, category(i)])),
        orders: new Map(orderIds.map((id, i) => [id, category(pickingCartIds.length + i)])),
    };
}

export interface OrderLoad {
    orderId: string;
    /** In cm³. */
    volume: number;
    buckets: number;
}

export interface Bucket {
    /** The order in the bucket, or null for a free bucket. */
    orderId: string | null;
    /** Percentage of the bucket's capacity in use, from 0 to 100. */
    fill: number;
}

export interface CartLoad {
    /** The cart's pick tasks, in picking order. */
    pickTasks: PickTask[];
    /** In cm³. */
    usedVolume: number;
    capacity: number;
    /** Largest order first. */
    orders: OrderLoad[];
    buckets: Bucket[];
    usedBuckets: number;
}

/**
 * How full a picking cart is. A bucket never holds two orders, so every order
 * on the picking cart takes up whole buckets, each but the last filled up.
 */
export function cartLoad(pickingCart: PickingCart, pickTaskById: Map<string, PickTask>, productById: Map<string, Product>): CartLoad {
    const pickTasks = pickTaskIdsOf(pickingCart)
        .map((id) => pickTaskById.get(id))
        .filter((pickTask): pickTask is PickTask => pickTask !== undefined);
    const volumeByOrderId = new Map<string, number>();
    for (const pickTask of pickTasks) {
        const volume = productById.get(pickTask.productId)?.volume ?? 0;
        volumeByOrderId.set(pickTask.orderId, (volumeByOrderId.get(pickTask.orderId) ?? 0) + volume);
    }
    const capacity = pickingCart.bucketCapacity;
    const orders = [...volumeByOrderId]
        .sort((a, b) => b[1] - a[1])
        .map(([orderId, volume]) => ({ orderId, volume, buckets: Math.ceil(volume / capacity) }));
    const buckets: Bucket[] = orders.flatMap((order) =>
        Array.from({ length: order.buckets }, (_, i) => {
            const volume = i < order.buckets - 1 ? capacity : order.volume - (order.buckets - 1) * capacity;
            return { orderId: order.orderId, fill: Math.ceil((100 * volume) / capacity) };
        }),
    );
    const usedBuckets = buckets.length;
    for (let i = usedBuckets; i < pickingCart.bucketCount; i++) {
        buckets.push({ orderId: null, fill: 0 });
    }
    return {
        pickTasks,
        usedVolume: orders.reduce((sum, order) => sum + order.volume, 0),
        capacity: pickingCart.bucketCount * capacity,
        orders,
        buckets,
        usedBuckets,
    };
}
