import type { RackSide, WarehouseLocation } from "./plan.ts";

// The warehouse layout mirrors the static structure of Warehouse.java: 5 columns (A to E) and
// 3 rows (1 to 3) of racks, each with 10 bays per side. Sizes are in drawing units; the SVG
// viewBox scales them to the width of the map.

export const WAREHOUSE_COLUMNS = ["A", "B", "C", "D", "E"];
export const WAREHOUSE_ROWS = ["1", "2", "3"];
export const WAREHOUSE_PADDING = 100;
export const RACK_PADDING = 80;
export const RACK_WIDTH = 150;
export const RACK_HEIGHT = 300;
export const RACK_BAYS = 10;
export const RACK_LINE_WIDTH = 5;
export const BAY_HEIGHT = RACK_HEIGHT / RACK_BAYS;
export const CONTENT_WIDTH = 2 * WAREHOUSE_PADDING + (RACK_WIDTH + RACK_PADDING) * WAREHOUSE_COLUMNS.length - RACK_PADDING;
export const CONTENT_HEIGHT = 2 * WAREHOUSE_PADDING + (RACK_HEIGHT + RACK_PADDING) * WAREHOUSE_ROWS.length - RACK_PADDING;

export interface Rack {
    id: string;
    columnIndex: number;
    x: number;
    y: number;
}

export interface Point {
    x: number;
    y: number;
}

export const RACKS: Map<string, Rack> = new Map(
    WAREHOUSE_COLUMNS.flatMap((column, columnIndex) =>
        WAREHOUSE_ROWS.map((row, rowIndex): [string, Rack] => {
            const id = column + row;
            return [
                id,
                {
                    id,
                    columnIndex,
                    x: WAREHOUSE_PADDING + columnIndex * (RACK_WIDTH + RACK_PADDING),
                    y: WAREHOUSE_PADDING + rowIndex * (RACK_HEIGHT + RACK_PADDING),
                },
            ];
        }),
    ),
);

/**
 * Every picking cart walks its own lane, offset by its index among the
 * picking carts, so paths through the same aisle stay apart.
 */
export interface Lane {
    index: number;
    count: number;
}

function aisleX(rack: Rack, side: RackSide, lane: Lane): number {
    const laneOffset = ((0.5 * RACK_PADDING) / lane.count) * lane.index;
    return side === "LEFT" ? rack.x - RACK_LINE_WIDTH - laneOffset : rack.x + RACK_WIDTH + RACK_LINE_WIDTH + laneOffset;
}

/** The point in the aisle next to a warehouse location, offset by the picking cart's lane. */
export function locationToPoint(location: WarehouseLocation, lane: Lane): Point {
    const rack = RACKS.get(location.rackId)!;
    return { x: aisleX(rack, location.side, lane), y: rack.y + location.bay * BAY_HEIGHT };
}

/** The point in the cross aisle above or below a rack side, offset by the picking cart's lane. */
function crossAislePoint(rack: Rack, side: RackSide, isAbove: boolean, lane: Lane): Point {
    const laneOffset = ((0.25 * RACK_PADDING) / lane.count) * lane.index;
    return {
        x: aisleX(rack, side, lane),
        y: isAbove ? rack.y - 0.25 * RACK_PADDING - laneOffset : rack.y + RACK_HEIGHT + 0.25 * RACK_PADDING + laneOffset,
    };
}

function isSharedAisle(startRack: Rack, startSide: RackSide, endRack: Rack, endSide: RackSide): boolean {
    return (
        (startSide === "LEFT" && endSide === "RIGHT" && endRack.columnIndex === startRack.columnIndex - 1) ||
        (startSide === "RIGHT" && endSide === "LEFT" && endRack.columnIndex === startRack.columnIndex + 1)
    );
}

/**
 * The points of the walk from one location to the next around the racks, the
 * way Warehouse.calculateDistance() measures it, excluding the start point.
 */
export function walkBetween(start: WarehouseLocation, end: WarehouseLocation, lane: Lane): Point[] {
    const startRack = RACKS.get(start.rackId)!;
    const endRack = RACKS.get(end.rackId)!;
    const startPoint = locationToPoint(start, lane);
    const endPoint = locationToPoint(end, lane);
    // Over the shortest end of the rack(s).
    const shortestEndIsAbove = start.bay + end.bay < 2 * RACK_BAYS - start.bay - end.bay;
    if (startRack === endRack && start.side === end.side) {
        // Same aisle of the same rack
        return [endPoint];
    }
    if (startRack === endRack) {
        // Around the rack
        return [
            crossAislePoint(startRack, start.side, shortestEndIsAbove, lane),
            crossAislePoint(endRack, end.side, shortestEndIsAbove, lane),
            endPoint,
        ];
    }
    if (startRack.x === endRack.x && start.side === end.side) {
        // Same aisle, different warehouse rows
        return [endPoint];
    }
    if (startRack.x === endRack.x) {
        // Same column, but the other aisle: cross over in the cross aisle between both racks
        const isAbove = startRack.y < endRack.y;
        return [crossAislePoint(endRack, start.side, isAbove, lane), crossAislePoint(endRack, end.side, isAbove, lane), endPoint];
    }
    if (startRack.y === endRack.y && isSharedAisle(startRack, start.side, endRack, end.side)) {
        // Neighbouring racks that face each other across one aisle
        return [{ x: endPoint.x, y: startPoint.y }, endPoint];
    }
    if (startRack.y === endRack.y) {
        // Same warehouse row, through the cross aisle
        return [
            crossAislePoint(startRack, start.side, shortestEndIsAbove, lane),
            crossAislePoint(endRack, end.side, shortestEndIsAbove, lane),
            endPoint,
        ];
    }
    // Different warehouse rows and columns
    const isAbove = endRack.y < startRack.y;
    const startCrossing = crossAislePoint(startRack, start.side, isAbove, lane);
    const endCrossing = crossAislePoint(endRack, end.side, isAbove, lane);
    return [startCrossing, { x: endCrossing.x, y: startCrossing.y }, endCrossing, endPoint];
}

export function isKnownLocation(location: WarehouseLocation | undefined): location is WarehouseLocation {
    return location !== undefined && RACKS.has(location.rackId);
}

/** The full walk of a picking cart: from its start, past every stop in order, and back again. */
export function walkPoints(start: WarehouseLocation, stops: WarehouseLocation[], lane: Lane): Point[] {
    const route = [start, ...stops, start];
    const points = [locationToPoint(start, lane)];
    for (let i = 1; i < route.length; i++) {
        points.push(...walkBetween(route[i - 1]!, route[i]!, lane));
    }
    return points;
}

export interface PickOrderLabel extends Point {
    /** The 1-based positions in the path of the stops this label stands for. */
    numbers: number[];
}

/**
 * Labels every stop with its position in the picking cart's path. Stops close
 * to each other share one label, so the numbers stay readable.
 */
export function pickOrderLabels(stops: WarehouseLocation[], lane: Lane): PickOrderLabel[] {
    const labelBandHeight = BAY_HEIGHT * 4;
    const labels: PickOrderLabel[] = [];
    stops.forEach((location, index) => {
        const point = locationToPoint(location, lane);
        const y = Math.floor(point.y / labelBandHeight) * labelBandHeight + (labelBandHeight / lane.count) * lane.index;
        const nearby = labels.find((label) => Math.abs(point.x - label.x) + Math.abs(y - label.y) < 2 * BAY_HEIGHT);
        if (nearby) {
            nearby.numbers.push(index + 1);
        } else {
            labels.push({ x: point.x, y, numbers: [index + 1] });
        }
    });
    return labels;
}

export function svgPath(points: Point[]): string {
    return points.map((point, i) => `${i === 0 ? "M" : "L"}${round(point.x)} ${round(point.y)}`).join(" ");
}

function round(value: number): number {
    return Math.round(value * 10) / 10;
}
