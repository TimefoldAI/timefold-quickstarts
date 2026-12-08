import type { VizCategory } from "@timefoldai/viz-core";
import { Alert, Badge, DataGate, DataTable, type DataTableColumn, Readout, Swatch } from "@timefoldai/viz-react";
import { useEffect, useMemo } from "react";

import {
    cartLoad,
    type CartLoad,
    formatDistance,
    formatLocation,
    type OrderLoad,
    orderCount,
    pickingCartIdsByOrderId,
    type PickingCart,
    type PickTask,
    type Product,
    unassignedPickTasks,
} from "./plan.ts";
import { pickingCartCardId, usePlanUi } from "./PlanUi.tsx";
import { usePlan } from "./usePlan.ts";

/** One card per picking cart: its buckets, the orders in them and the pick tasks in picking order. */
export default function PlanPage() {
    const { plan, productById, pickTaskById, colours } = usePlan();
    const { focusedPickingCartId, clearFocus } = usePlanUi();

    const { loads, splitCarts, unassignedCount } = useMemo(
        () => ({
            loads: new Map((plan?.pickingCarts ?? []).map((cart) => [cart.id, cartLoad(cart, pickTaskById, productById)])),
            splitCarts: plan ? pickingCartIdsByOrderId(plan) : new Map<string, Set<string>>(),
            unassignedCount: plan ? unassignedPickTasks(plan).length : 0,
        }),
        [plan, pickTaskById, productById],
    );

    // Opened from the map's picking cart list: bring that picking cart's card into view.
    useEffect(() => {
        if (!focusedPickingCartId || !plan) return;
        document.getElementById(pickingCartCardId(focusedPickingCartId))?.scrollIntoView({ behavior: "smooth" });
        clearFocus();
    }, [focusedPickingCartId, plan, clearFocus]);

    const orderCategory = (orderId: string) => colours.orders.get(orderId) ?? 1;

    return (
        <DataGate phase={plan === undefined ? "loading" : plan.pickingCarts.length === 0 ? "empty" : "ready"}>
            <div className="flex flex-col gap-4">
                <PlanSummary unassignedCount={unassignedCount} />
                {/* Every picking cart gets a card, even an empty one, so an unsolved plan still shows the capacity there is to fill. */}
                {plan?.pickingCarts.map((cart) => (
                    <PickingCartCard
                        key={cart.id}
                        cart={cart}
                        load={loads.get(cart.id)!}
                        category={colours.pickingCarts.get(cart.id) ?? 1}
                        orderCategory={orderCategory}
                        otherCartsOf={(orderId) => [...(splitCarts.get(orderId) ?? [])].filter((id) => id !== cart.id)}
                        productById={productById}
                    />
                ))}
            </div>
        </DataGate>
    );
}

/** The plan's size and, once solved, its total distance. */
export function PlanSummary({ unassignedCount }: { unassignedCount: number }) {
    const { plan } = usePlan();
    if (!plan) return null;
    const distances = plan.pickingCarts.map((cart) => cart.travelDistance).filter((d): d is number => d != null);
    return (
        <div className="flex flex-wrap items-center gap-3">
            <Readout>{plan.pickingCarts.length} picking carts</Readout>
            <Readout>{orderCount(plan)} orders</Readout>
            <Readout>{plan.pickTasks.length} pick tasks</Readout>
            {distances.length > 0 && <Readout>{distances.reduce((a, b) => a + b, 0)} m total distance</Readout>}
            {unassignedCount > 0 ? (
                <Badge state="warning">{unassignedCount} unassigned</Badge>
            ) : (
                <Badge state="positive">All pick tasks assigned</Badge>
            )}
        </div>
    );
}

interface PickingCartCardProps {
    cart: PickingCart;
    load: CartLoad;
    category: VizCategory;
    orderCategory: (orderId: string) => VizCategory;
    otherCartsOf: (orderId: string) => string[];
    productById: Map<string, Product>;
}

function PickingCartCard({ cart, load, category, orderCategory, otherCartsOf, productById }: PickingCartCardProps) {
    const orderColumns: DataTableColumn<OrderLoad>[] = [
        {
            key: "order",
            header: "Order",
            rowHeader: true,
            cell: (order) => {
                const others = otherCartsOf(order.orderId);
                return (
                    <span className="flex flex-wrap items-center gap-1">
                        <Badge category={orderCategory(order.orderId)}>{order.orderId}</Badge>
                        {others.length > 0 && (
                            <span className="text-viz-muted text-xs">
                                also on {others.map((id) => `picking cart ${id}`).join(", ")}
                            </span>
                        )}
                    </span>
                );
            },
        },
        { key: "volume", header: "Volume", numeric: true, cell: (order) => order.volume },
        { key: "buckets", header: "Buckets", numeric: true, cell: (order) => order.buckets },
    ];

    const pickTaskColumns: DataTableColumn<{ pickTask: PickTask; position: number }>[] = [
        { key: "position", header: "#", numeric: true, cell: (row) => row.position },
        { key: "location", header: "Location", cell: (row) => locationOf(productById.get(row.pickTask.productId)) },
        { key: "order", header: "Order", cell: (row) => <Badge category={orderCategory(row.pickTask.orderId)}>{row.pickTask.orderId}</Badge> },
        { key: "pickTask", header: "Pick task", rowHeader: true, cell: (row) => row.pickTask.id },
        { key: "product", header: "Product", cell: (row) => productById.get(row.pickTask.productId)?.name ?? row.pickTask.productId },
        { key: "volume", header: "Volume", numeric: true, cell: (row) => productById.get(row.pickTask.productId)?.volume ?? "-" },
    ];

    return (
        <section id={pickingCartCardId(cart.id)} className="border-border scroll-mt-4 rounded-lg border" aria-label={`Picking cart ${cart.id}`}>
            <header className="border-border flex flex-wrap items-center gap-2 border-b px-4 py-2">
                <Swatch color={`var(--viz-cat-${category})`} />
                <h2 className="m-0 text-base leading-tight font-medium">Picking cart {cart.id}</h2>
                <span className="text-viz-muted ml-auto text-sm">
                    {load.pickTasks.length} items · {load.usedVolume} / {load.capacity} cm³ · {formatDistance(cart.travelDistance)}
                </span>
            </header>
            <div className="grid gap-4 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap gap-1" aria-label="Buckets">
                        {load.buckets.map((bucket, i) => (
                            <div
                                key={i}
                                className="border-border h-10 w-10 overflow-hidden rounded border"
                                title={bucket.orderId ? `${bucket.fill}% of the bucket holds order ${bucket.orderId}` : "Free bucket"}
                            >
                                {bucket.orderId && (
                                    <div
                                        className="h-full"
                                        style={{ width: `${bucket.fill}%`, background: `var(--viz-cat-${orderCategory(bucket.orderId)})` }}
                                    />
                                )}
                            </div>
                        ))}
                    </div>
                    {load.usedBuckets > cart.bucketCount && (
                        <Alert variant="error">
                            Needs {load.usedBuckets} buckets, but only has {cart.bucketCount}.
                        </Alert>
                    )}
                    {load.orders.length > 0 && (
                        <DataTable columns={orderColumns} rows={load.orders} rowKey={(order) => order.orderId} size="sm" />
                    )}
                    <small className="text-viz-muted">
                        {cart.bucketCount} buckets of {cart.bucketCapacity} cm³
                    </small>
                </div>
                <div className="max-h-[22rem] overflow-auto">
                    {load.pickTasks.length === 0 ? (
                        <p className="text-viz-muted">No pick tasks on this picking cart yet.</p>
                    ) : (
                        <DataTable
                            columns={pickTaskColumns}
                            rows={load.pickTasks.map((pickTask, i) => ({ pickTask, position: i + 1 }))}
                            rowKey={(row) => row.pickTask.id}
                            size="sm"
                        />
                    )}
                </div>
            </div>
        </section>
    );
}

export function locationOf(product: Product | undefined): string {
    return product ? formatLocation(product.location) : "-";
}
