import {
    useDataSet,
    useDataSetLoadState,
    useDemoData,
    useSolveControl,
    useViewChannel,
    type VisualizationConfig,
    VisualizationProvider,
} from "@timefoldai/viz-platform";
import { AppShell, type AppShellPage, DataGateStatusProvider, SolveButton, usePageRoute } from "@timefoldai/viz-react";
import { useCallback, useMemo, useState } from "react";
import { TbReportAnalytics } from "react-icons/tb";

import MapPage from "./MapPage.tsx";
import { mergePickingPlan, type PickingPlan, type PickingPlanInput, type PickingPlanOutput, unassignedPickTasks } from "./plan.ts";
import PlanPage from "./PlanPage.tsx";
import { PLAN_PAGE, PlanUiProvider } from "./PlanUi.tsx";
import ScoreAnalysisPanel from "./ScoreAnalysisPanel.tsx";
import UnassignedPage from "./UnassignedPage.tsx";

const config: VisualizationConfig<PickingPlanInput, PickingPlanOutput, PickingPlan> = {
    // Quarkus prefixes model.api.version (v1) to PickingPlanResource's @Path("/picking-plans").
    dataSetPath: "/v1/picking-plans",
    demoDataSetPath: "/v1/demo-data",
    mergeData: mergePickingPlan,
};

const UNASSIGNED_PAGE = "unassigned";
const PAGE_KEYS = [PLAN_PAGE, "map", UNASSIGNED_PAGE];
const DEFAULT_PAGE = PLAN_PAGE;

export default function App() {
    return (
        <VisualizationProvider<PickingPlanInput, PickingPlanOutput, PickingPlan> config={config}>
            <Shell />
        </VisualizationProvider>
    );
}

/** The toolbar (score, solve, demo data) and page switching around the picking plan. */
function Shell() {
    const data = useDataSet<PickingPlanInput, PickingPlanOutput, PickingPlan>();

    // Demo data belongs to the standalone page: on the Timefold Platform, the platform picks the dataset.
    const demo = useDemoData<PickingPlanInput>({ enabled: data.isDevelopment });

    const [page, navigate] = usePageRoute(DEFAULT_PAGE);
    const navigateFromPlatform = useCallback((key: string) => navigate(key, { replace: true }), [navigate]);
    useViewChannel({ viewKeys: PAGE_KEYS, activeView: page, onNavigate: navigateFromPlatform, enabled: data.isOnPlatform });

    const { dataError, isSolving } = useDataSetLoadState({ importError: demo.importError });
    const solveControl = useSolveControl();

    // Score analysis is a development aid: the toolbar action only renders in
    // the standalone header, and is only passed in a development context too.
    const [analysisOpen, setAnalysisOpen] = useState(false);
    const { isDevelopment, dataSetId } = data;

    const toolbar = useMemo(
        () => ({
            score: data.score,
            solve: <SolveButton {...solveControl} />,
            demo,
            action: isDevelopment
                ? {
                      label: "Score analysis",
                      icon: TbReportAnalytics,
                      // A run only exists once the dataset has been sent to solve.
                      disabled: !dataSetId,
                      onClick: () => setAnalysisOpen(true),
                  }
                : undefined,
        }),
        [data.score, solveControl, demo, isDevelopment, dataSetId],
    );

    const unassignedCount = data.mergedData ? unassignedPickTasks(data.mergedData).length : undefined;
    const pages = useMemo<AppShellPage[]>(
        () => [
            { value: PLAN_PAGE, label: "Picking plan", content: <PlanPage /> },
            { value: "map", label: "Map", content: <MapPage /> },
            {
                value: UNASSIGNED_PAGE,
                label: unassignedCount === undefined ? "Unassigned" : `Unassigned (${unassignedCount})`,
                content: <UnassignedPage />,
            },
        ],
        [unassignedCount],
    );

    return (
        <DataGateStatusProvider busy={isSolving} error={dataError}>
            <PlanUiProvider navigate={navigate}>
                <AppShell
                    title="Order Picking"
                    pages={pages}
                    // A stale ?page= would otherwise render nothing at all.
                    page={PAGE_KEYS.includes(page) ? page : DEFAULT_PAGE}
                    onPageChange={navigate}
                    onPlatform={data.isOnPlatform}
                    toolbar={toolbar}
                />
            </PlanUiProvider>
            {isDevelopment && (
                <ScoreAnalysisPanel open={analysisOpen} onOpenChange={setAnalysisOpen} dataSetPath={config.dataSetPath} />
            )}
        </DataGateStatusProvider>
    );
}
