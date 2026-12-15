import { describe, expect, it } from "vitest";

import type { WarehouseLocation } from "./plan.ts";
import { locationToPoint, pickOrderLabels, RACKS, svgPath, walkBetween, walkPoints } from "./warehouse.ts";

const lane = { index: 0, count: 1 };
const at = (rackId: string, side: "LEFT" | "RIGHT", bay: number): WarehouseLocation => ({ rackId, side, bay });

describe("warehouse geometry", () => {
    it("has 15 racks, A1 to E3", () => {
        expect(RACKS.size).toBe(15);
        expect(RACKS.has("A1")).toBe(true);
        expect(RACKS.has("E3")).toBe(true);
    });

    it("places a location in the aisle next to its rack side", () => {
        const left = locationToPoint(at("A1", "LEFT", 0), lane);
        const right = locationToPoint(at("A1", "RIGHT", 10), lane);
        expect(left.x).toBeLessThan(RACKS.get("A1")!.x);
        expect(right.x).toBeGreaterThan(RACKS.get("A1")!.x);
        expect(right.y - left.y).toBe(300);
    });

    it("offsets lanes so carts in the same aisle stay apart", () => {
        const first = locationToPoint(at("B1", "RIGHT", 3), { index: 0, count: 2 });
        const second = locationToPoint(at("B1", "RIGHT", 3), { index: 1, count: 2 });
        expect(second.x).not.toBe(first.x);
    });

    it("walks straight within an aisle and around a rack otherwise", () => {
        expect(walkBetween(at("A1", "LEFT", 1), at("A1", "LEFT", 5), lane)).toHaveLength(1);
        expect(walkBetween(at("A1", "LEFT", 1), at("A1", "RIGHT", 2), lane)).toHaveLength(3);
        expect(walkBetween(at("A1", "LEFT", 1), at("C3", "RIGHT", 2), lane)).toHaveLength(4);
    });

    it("walks from the start past every stop and back", () => {
        const start = at("A1", "LEFT", 0);
        const points = walkPoints(start, [at("A1", "LEFT", 4)], lane);
        expect(points[0]).toEqual(points[points.length - 1]);
        expect(svgPath(points).startsWith("M")).toBe(true);
    });

    it("merges labels of stops close to each other", () => {
        const labels = pickOrderLabels([at("A1", "LEFT", 1), at("A1", "LEFT", 2), at("E3", "RIGHT", 9)], lane);
        expect(labels.map((label) => label.numbers)).toEqual([[1, 2], [3]]);
    });
});
