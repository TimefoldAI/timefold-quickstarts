import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";

/**
 * UI state shared between pages that outlives a page switch: the picking
 * carts hidden on the map, and the picking cart the plan page should scroll to.
 */
interface PlanUi {
    hiddenPickingCartIds: ReadonlySet<string>;
    setPickingCartShown: (pickingCartId: string, shown: boolean) => void;
    /** Switches to the plan page and scrolls to the picking cart's card. */
    showPickingCart: (pickingCartId: string) => void;
    focusedPickingCartId: string | null;
    clearFocus: () => void;
}

const PlanUiContext = createContext<PlanUi | null>(null);

export const PLAN_PAGE = "plan";

export function PlanUiProvider({ navigate, children }: { navigate: (page: string) => void; children: ReactNode }) {
    const [hiddenPickingCartIds, setHidden] = useState<ReadonlySet<string>>(new Set());
    const [focusedPickingCartId, setFocused] = useState<string | null>(null);

    const setPickingCartShown = useCallback((pickingCartId: string, shown: boolean) => {
        setHidden((hidden) => {
            const next = new Set(hidden);
            if (shown) next.delete(pickingCartId);
            else next.add(pickingCartId);
            return next;
        });
    }, []);
    const showPickingCart = useCallback(
        (pickingCartId: string) => {
            setFocused(pickingCartId);
            navigate(PLAN_PAGE);
        },
        [navigate],
    );
    const clearFocus = useCallback(() => setFocused(null), []);

    const value = useMemo(
        () => ({ hiddenPickingCartIds, setPickingCartShown, showPickingCart, focusedPickingCartId, clearFocus }),
        [hiddenPickingCartIds, setPickingCartShown, showPickingCart, focusedPickingCartId, clearFocus],
    );
    return <PlanUiContext.Provider value={value}>{children}</PlanUiContext.Provider>;
}

export function usePlanUi(): PlanUi {
    const ui = useContext(PlanUiContext);
    if (!ui) throw new Error("usePlanUi needs a PlanUiProvider");
    return ui;
}

/** The id of a picking cart's card on the plan page. */
export function pickingCartCardId(pickingCartId: string): string {
    return `picking-cart-${pickingCartId}`;
}
