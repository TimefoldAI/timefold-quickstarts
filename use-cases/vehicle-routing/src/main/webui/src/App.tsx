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
import { mergeRoutePlan, type RoutePlan, type RoutePlanInput, type RoutePlanOutput } from "./routePlan.ts";
import ScoreAnalysisPanel from "./ScoreAnalysisPanel.tsx";
import VehiclesPage from "./VehiclesPage.tsx";
import VisitsPage from "./VisitsPage.tsx";

const config: VisualizationConfig<RoutePlanInput, RoutePlanOutput, RoutePlan> = {
    // Quarkus prefixes model.api.version (v1) to VehicleRoutePlanResource's @Path("/route-plans").
    dataSetPath: "/v1/route-plans",
    demoDataSetPath: "/v1/demo-data",
    mergeData: mergeRoutePlan,
};

const PAGES: AppShellPage[] = [
    { value: "map", label: "Map", content: <MapPage /> },
    { value: "vehicles", label: "By vehicle", content: <VehiclesPage /> },
    { value: "visits", label: "By visit", content: <VisitsPage /> },
];

const PAGE_KEYS = PAGES.map((page) => page.value);
const DEFAULT_PAGE = PAGE_KEYS[0]!;

export default function App() {
    return (
        <VisualizationProvider<RoutePlanInput, RoutePlanOutput, RoutePlan> config={config}>
            <Shell />
        </VisualizationProvider>
    );
}

/** The toolbar (score, solve, demo data) and page switching around the route plan. */
function Shell() {
    const data = useDataSet<RoutePlanInput, RoutePlanOutput, RoutePlan>();

    // Demo data belongs to the standalone page: on the Timefold Platform, the platform picks the dataset.
    const demo = useDemoData<RoutePlanInput>({ enabled: data.isDevelopment });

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

    return (
        <DataGateStatusProvider busy={isSolving} error={dataError}>
            <AppShell
                title="Vehicle Routing"
                pages={PAGES}
                // A stale ?page= would otherwise render nothing at all.
                page={PAGE_KEYS.includes(page) ? page : DEFAULT_PAGE}
                onPageChange={navigate}
                onPlatform={data.isOnPlatform}
                toolbar={toolbar}
            />
            {isDevelopment && (
                <ScoreAnalysisPanel open={analysisOpen} onOpenChange={setAnalysisOpen} dataSetPath={config.dataSetPath} />
            )}
        </DataGateStatusProvider>
    );
}
