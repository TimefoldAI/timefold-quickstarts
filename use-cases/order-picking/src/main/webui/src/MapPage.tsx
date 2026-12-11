import { DataGate, DataTable, type DataTableColumn, Link, Swatch, Switch } from "@timefoldai/viz-react";
import { useMemo } from "react";

import { formatDistance, formatLocation, type PickingCart, pickTaskIdsOf, unassignedPickTasks, type WarehouseLocation } from "./plan.ts";
import { PlanSummary } from "./PlanPage.tsx";
import { usePlanUi } from "./PlanUi.tsx";
import { usePlan } from "./usePlan.ts";
import {
    CONTENT_HEIGHT,
    CONTENT_WIDTH,
    isKnownLocation,
    type Lane,
    locationToPoint,
    pickOrderLabels,
    RACK_HEIGHT,
    RACK_LINE_WIDTH,
    RACK_WIDTH,
    RACKS,
    svgPath,
    walkPoints,
} from "./warehouse.ts";

interface CartPath {
    cart: PickingCart;
    lane: Lane;
    stops: WarehouseLocation[];
    stopTitles: string[];
    colour: string;
}

/** The warehouse floor with every picking cart's walk, and the list of picking carts to show or hide. */
export default function MapPage() {
    const { plan, productById, pickTaskById, colours } = usePlan();
    const { hiddenPickingCartIds, setPickingCartShown, showPickingCart } = usePlanUi();

    const paths = useMemo<CartPath[]>(() => {
        const carts = plan?.pickingCarts ?? [];
        return carts.flatMap((cart, index) => {
            const stops: WarehouseLocation[] = [];
            const stopTitles: string[] = [];
            for (const pickTaskId of pickTaskIdsOf(cart)) {
                const pickTask = pickTaskById.get(pickTaskId);
                const product = pickTask && productById.get(pickTask.productId);
                if (!product || !isKnownLocation(product.location)) continue;
                stops.push(product.location);
                stopTitles.push(`${stops.length}. ${product.name} for order ${pickTask.orderId} (${formatLocation(product.location)})`);
            }
            if (stops.length === 0 || !isKnownLocation(cart.location)) return [];
            const colour = `var(--viz-cat-${colours.pickingCarts.get(cart.id) ?? 1})`;
            return [{ cart, lane: { index, count: carts.length }, stops, stopTitles, colour }];
        });
    }, [plan, productById, pickTaskById, colours]);
    const visiblePaths = paths.filter((path) => !hiddenPickingCartIds.has(path.cart.id));

    const columns: DataTableColumn<PickingCart>[] = [
        {
            key: "show",
            header: "Show",
            cell: (cart) => (
                <Switch
                    checked={!hiddenPickingCartIds.has(cart.id)}
                    onCheckedChange={(shown) => setPickingCartShown(cart.id, shown)}
                    aria-label={`Show the path of picking cart ${cart.id}`}
                />
            ),
        },
        {
            key: "cart",
            header: "Picking cart",
            rowHeader: true,
            cell: (cart) => (
                <span className="flex items-center gap-2 whitespace-nowrap">
                    <Swatch color={`var(--viz-cat-${colours.pickingCarts.get(cart.id) ?? 1})`} />
                    <Link
                        href={`#picking-cart-${cart.id}`}
                        onClick={(event) => {
                            event.preventDefault();
                            showPickingCart(cart.id);
                        }}
                    >
                        Picking cart {cart.id}
                    </Link>
                </span>
            ),
        },
        { key: "items", header: "Items", numeric: true, cell: (cart) => pickTaskIdsOf(cart).length },
        { key: "distance", header: "Distance", numeric: true, cell: (cart) => formatDistance(cart.travelDistance) },
    ];

    return (
        <DataGate phase={plan === undefined ? "loading" : plan.pickingCarts.length === 0 ? "empty" : "ready"}>
            <div className="flex flex-col gap-4">
                <PlanSummary unassignedCount={plan ? unassignedPickTasks(plan).length : 0} />
                <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                    <figure className="flex flex-col gap-2">
                        <WarehouseMap paths={visiblePaths} />
                        <figcaption className="text-viz-muted text-sm">
                            A rack is 2 meters wide and 10 meters long. The numbers on a path are the order in which the picking cart picks.
                        </figcaption>
                    </figure>
                    <div className="overflow-x-auto">
                        <DataTable columns={columns} rows={plan?.pickingCarts ?? []} rowKey={(cart) => cart.id} size="sm" />
                    </div>
                </div>
            </div>
        </DataGate>
    );
}

function WarehouseMap({ paths }: { paths: CartPath[] }) {
    return (
        <svg
            viewBox={`0 0 ${CONTENT_WIDTH} ${CONTENT_HEIGHT}`}
            className="border-border block h-auto w-full rounded-lg border"
            role="img"
            aria-label="Warehouse map with the path of every picking cart"
        >
            {[...RACKS.values()].map((rack) => (
                <g key={rack.id} className="text-viz-muted">
                    <rect
                        x={rack.x}
                        y={rack.y}
                        width={RACK_WIDTH}
                        height={RACK_HEIGHT}
                        fill="var(--viz-empty)"
                        stroke="currentColor"
                        strokeWidth={RACK_LINE_WIDTH}
                    />
                    <text
                        x={rack.x + RACK_WIDTH / 2}
                        y={rack.y + RACK_HEIGHT / 2}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fontSize={30}
                        fill="currentColor"
                    >
                        {rack.id}
                    </text>
                </g>
            ))}
            {paths.map(({ cart, lane, stops, stopTitles, colour }) => {
                const start = locationToPoint(cart.location, lane);
                return (
                    <g key={cart.id} stroke={colour} fill={colour}>
                        <path d={svgPath(walkPoints(cart.location, stops, lane))} fill="none" strokeWidth={5} strokeLinejoin="round" />
                        <rect x={start.x - 10} y={start.y - 10} width={20} height={20} strokeWidth={0}>
                            <title>Start of picking cart {cart.id} ({formatLocation(cart.location)})</title>
                        </rect>
                        {stops.map((stop, i) => {
                            const point = locationToPoint(stop, lane);
                            return (
                                <circle key={i} cx={point.x} cy={point.y} r={7} strokeWidth={0}>
                                    <title>{`Picking cart ${cart.id}: ${stopTitles[i]}`}</title>
                                </circle>
                            );
                        })}
                    </g>
                );
            })}
            {/* Labels last, so no path crosses over them. */}
            {paths.map(({ cart, lane, stops, colour }) => (
                <g key={cart.id} fill={colour} fontSize={22} fontWeight="bold" textAnchor="middle">
                    {pickOrderLabels(stops, lane).map((label) => (
                        <text
                            key={`${label.x},${label.y}`}
                            x={label.x}
                            y={label.y}
                            stroke="var(--tf-color-background)"
                            strokeWidth={5}
                            paintOrder="stroke"
                            pointerEvents="none"
                        >
                            {label.numbers.join(", ")}
                        </text>
                    ))}
                </g>
            ))}
        </svg>
    );
}
