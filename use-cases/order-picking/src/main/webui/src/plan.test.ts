import { indexBy } from "@timefoldai/viz-core";
import { describe, expect, it } from "vitest";

import {
    cartLoad,
    formatDistance,
    formatLocation,
    mergePickingPlan,
    orderCount,
    pickingCartIdsByOrderId,
    type PickingPlanInput,
    planColours,
    unassignedPickTasks,
} from "./plan.ts";

const input: PickingPlanInput = {
    products: [
        { id: "p1", name: "Milk", volume: 60, location: { rackId: "A1", side: "LEFT", bay: 2 } },
        { id: "p2", name: "Bread", volume: 30, location: { rackId: "B2", side: "RIGHT", bay: 7 } },
    ],
    pickTasks: [
        { id: "t1", orderId: "o1", productId: "p1" },
        { id: "t2", orderId: "o1", productId: "p2" },
        { id: "t3", orderId: "o2", productId: "p2" },
    ],
    pickingCarts: [
        { id: "c1", bucketCount: 3, bucketCapacity: 50, location: { rackId: "A1", side: "LEFT", bay: 0 }, pickTaskIds: [] },
        { id: "c2", bucketCount: 2, bucketCapacity: 50, location: { rackId: "A1", side: "LEFT", bay: 0 } },
    ],
};

describe("mergePickingPlan", () => {
    it("returns the input as-is before the first solve", () => {
        expect(mergePickingPlan(input, undefined)).toEqual(input);
    });

    it("folds each picking cart's path and distance onto the input, keeping its details", () => {
        const merged = mergePickingPlan(input, {
            pickingCarts: [{ id: "c2", pickTaskIds: ["t3", "t1"], travelDistance: 42 }],
        });

        expect(merged.pickingCarts).toEqual([input.pickingCarts[0], { ...input.pickingCarts[1], pickTaskIds: ["t3", "t1"], travelDistance: 42 }]);
        expect(merged.products).toBe(input.products);
        expect(merged.pickTasks).toBe(input.pickTasks);
    });
});

describe("plan helpers", () => {
    const solved = mergePickingPlan(input, {
        pickingCarts: [
            { id: "c1", pickTaskIds: ["t1", "t2"], travelDistance: 10 },
            { id: "c2", pickTaskIds: ["t3"], travelDistance: 5 },
        ],
    });

    it("counts orders and finds unassigned pick tasks", () => {
        expect(orderCount(input)).toBe(2);
        expect(unassignedPickTasks(input).map((t) => t.id)).toEqual(["t1", "t2", "t3"]);
        expect(unassignedPickTasks(solved)).toEqual([]);
    });

    it("lists the picking carts of each order", () => {
        const partial = mergePickingPlan(input, {
            pickingCarts: [
                { id: "c1", pickTaskIds: ["t1"], travelDistance: 1 },
                { id: "c2", pickTaskIds: ["t2", "t3"], travelDistance: 1 },
            ],
        });
        const carts = pickingCartIdsByOrderId(partial);
        expect([...carts.get("o1")!]).toEqual(["c1", "c2"]);
        expect([...carts.get("o2")!]).toEqual(["c2"]);
    });

    it("formats distances and locations", () => {
        expect(formatDistance(undefined)).toBe("-");
        expect(formatDistance(12)).toBe("12 m");
        expect(formatLocation({ rackId: "C3", side: "RIGHT", bay: 4 })).toBe("C3 right bay 4");
    });

    it("gives every picking cart and order its own colour", () => {
        const colours = planColours(input);
        const all = [...colours.pickingCarts.values(), ...colours.orders.values()];
        expect(new Set(all).size).toBe(4);
        expect(colours.pickingCarts.get("c1")).toBe(1);
        expect(colours.orders.get("o1")).toBe(3);
    });
});

describe("cartLoad", () => {
    const pickTaskById = indexBy(input.pickTasks, (t) => t.id);
    const productById = indexBy(input.products, (p) => p.id);

    it("fills whole buckets per order, largest order first, and pads with free buckets", () => {
        const load = cartLoad({ ...input.pickingCarts[0]!, pickTaskIds: ["t3", "t1", "t2"] }, pickTaskById, productById);

        expect(load.usedVolume).toBe(120);
        expect(load.capacity).toBe(150);
        expect(load.orders).toEqual([
            { orderId: "o1", volume: 90, buckets: 2 },
            { orderId: "o2", volume: 30, buckets: 1 },
        ]);
        expect(load.buckets).toEqual([
            { orderId: "o1", fill: 100 },
            { orderId: "o1", fill: 80 },
            { orderId: "o2", fill: 60 },
        ]);
        expect(load.pickTasks.map((t) => t.id)).toEqual(["t3", "t1", "t2"]);
    });

    it("reports more used buckets than the cart has", () => {
        const load = cartLoad({ ...input.pickingCarts[1]!, pickTaskIds: ["t1", "t2", "t3"] }, pickTaskById, productById);
        expect(load.usedBuckets).toBe(3);
        expect(load.buckets).toHaveLength(3);
    });

    it("has only free buckets when empty", () => {
        const load = cartLoad(input.pickingCarts[1]!, pickTaskById, productById);
        expect(load.buckets).toEqual([
            { orderId: null, fill: 0 },
            { orderId: null, fill: 0 },
        ]);
    });
});
