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

import ScoreAnalysisPanel from "./ScoreAnalysisPanel.tsx";
import { mergeSchedule, type ProjectJobSchedule, type ProjectJobScheduleInput, type ProjectJobScheduleOutput } from "./schedule.ts";
import { ByJobPage, ByResourcePage } from "./SchedulePages.tsx";

const config: VisualizationConfig<ProjectJobScheduleInput, ProjectJobScheduleOutput, ProjectJobSchedule> = {
    // Quarkus prefixes model.api.version (v1) to ProjectJobScheduleResource's @Path("/schedules").
    dataSetPath: "/v1/schedules",
    demoDataSetPath: "/v1/demo-data",
    mergeData: mergeSchedule,
};

const PAGES: AppShellPage[] = [
    { value: "jobs", label: "By job", content: <ByJobPage /> },
    { value: "resources", label: "By resource", content: <ByResourcePage /> },
];

const PAGE_KEYS = PAGES.map((page) => page.value);
const DEFAULT_PAGE = PAGE_KEYS[0]!;

export default function App() {
    return (
        <VisualizationProvider<ProjectJobScheduleInput, ProjectJobScheduleOutput, ProjectJobSchedule> config={config}>
            <Shell />
        </VisualizationProvider>
    );
}

/** The toolbar (score, solve, demo data) and page switching around the schedule. */
function Shell() {
    const data = useDataSet<ProjectJobScheduleInput, ProjectJobScheduleOutput, ProjectJobSchedule>();

    // Demo data belongs to the standalone page: on the Timefold Platform, the platform picks the dataset.
    const demo = useDemoData<ProjectJobScheduleInput>({ enabled: data.isDevelopment });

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
                title="Project Job Scheduling"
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
