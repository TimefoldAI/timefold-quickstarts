import { useDataSet } from "@timefoldai/viz-platform";
import { Badge, DetailPanel, useDetailPanelLayout } from "@timefoldai/viz-react";
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { TbChevronRight } from "react-icons/tb";

import { type ConstraintImpact, constraintImpacts, isBroken, type ScoreAnalysis } from "./score.ts";

type Load =
    | { state: "loading" }
    | { state: "loaded"; analysis: ScoreAnalysis }
    | { state: "failed"; message: string };

interface ScoreAnalysisPanelProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** The model's dataset path, such as "/v1/timetables": the analysis is at <path>/{id}/score-analysis. */
    dataSetPath: string;
}

/**
 * The run's score explained per constraint, with what each match is about.
 * Opened from the standalone toolbar; refreshes whenever the score changes.
 */
export default function ScoreAnalysisPanel({ open, onOpenChange, dataSetPath }: ScoreAnalysisPanelProps) {
    // A viewport-sized layer the overlay panel is positioned and sized against.
    const layer = useRef<HTMLDivElement>(null);
    const { placement } = useDetailPanelLayout(layer);
    // On a phone the library's full-width sheet stays; anywhere wider, the panel floats centered.
    const centered = placement !== "sheet";

    return (
        <div ref={layer} className="pointer-events-none fixed inset-0 z-10">
            <DetailPanel
                className="pointer-events-auto overflow-y-auto"
                style={centered ? CENTERED : undefined}
                open={open}
                onOpenChange={onOpenChange}
                title="Score analysis"
                placement={centered ? "overlay" : placement}
                initialFocus
            >
                {open && <ScoreAnalysisContent dataSetPath={dataSetPath} />}
            </DetailPanel>
        </div>
    );
}

/**
 * Centers the overlay below the toolbar, much wider than the library's 18rem
 * side panel: the overlay is anchored right-0 and sized by this CSS variable.
 */
const CENTERED = {
    "--viz-detail-panel-width-overlay": "min(64rem, calc(100vw - 2rem))",
    right: "50%",
    transform: "translateX(50%)",
    top: "5.5rem",
    maxHeight: "calc(100% - 7rem)",
} as CSSProperties;

function ScoreAnalysisContent({ dataSetPath }: { dataSetPath: string }) {
    const { dataSetId, score } = useDataSet();
    const [load, setLoad] = useState<Load>({ state: "loading" });

    useEffect(() => {
        if (!dataSetId) return;
        const abort = new AbortController();
        // A plain same-origin fetch: this panel only exists on the standalone
        // development page, which is served by the app's own backend.
        const url = `${dataSetPath}/${encodeURIComponent(dataSetId)}/score-analysis?includeJustifications=true`;
        fetch(url, { signal: abort.signal, headers: { Accept: "application/json" } })
            .then(async (response) => {
                if (!response.ok) {
                    setLoad({ state: "failed", message: await explain(response) });
                    return;
                }
                setLoad({ state: "loaded", analysis: (await response.json()) as ScoreAnalysis });
            })
            .catch((error: Error) => {
                if (error.name !== "AbortError") setLoad({ state: "failed", message: `Score analysis failed: ${error.message}` });
            });
        return () => abort.abort();
    }, [dataSetPath, dataSetId, score]);

    const constraints = useMemo(() => (load.state === "loaded" ? constraintImpacts(load.analysis) : []), [load]);

    if (!dataSetId) return <p>Solve the dataset first: score analysis explains the score of a run.</p>;
    if (load.state === "loading") return <p className="text-viz-muted">Analyzing the score...</p>;
    if (load.state === "failed") return <p>{load.message}</p>;

    return (
        <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="m-0">
                    Score <strong>{load.analysis.score}</strong>
                </p>
                <p className="text-viz-muted m-0 text-xs">Click a constraint to see what each match is about.</p>
            </div>
            <div className="text-viz-muted grid grid-cols-[1.25rem_1fr_auto] sm:grid-cols-[1.25rem_1fr_7rem_6rem_6rem] gap-3 px-3 text-xs font-medium">
                <span />
                <span>Constraint</span>
                <span className="hidden text-right sm:block">Matches</span>
                <span className="hidden text-right sm:block">Weight</span>
                <span className="text-right">Score</span>
            </div>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {constraints.map((constraint) => (
                    <ConstraintRow key={constraint.key} constraint={constraint} />
                ))}
            </ul>
        </div>
    );
}

// On a phone only the name and score fit: the match count is in the "Show N matches" link.
const ROW = "grid grid-cols-[1.25rem_1fr_auto] sm:grid-cols-[1.25rem_1fr_7rem_6rem_6rem] items-center gap-3 px-3 py-2";

function ConstraintRow({ constraint }: { constraint: ConstraintImpact }) {
    const matches = `${constraint.matchCount} ${constraint.matchCount === 1 ? "match" : "matches"}`;
    const metrics = (
        <>
            <span className="text-viz-muted hidden text-right text-xs sm:block">{matches}</span>
            <span className="text-viz-muted hidden text-right text-xs sm:block">
                {constraint.weight} {constraint.level}
            </span>
            <span className="text-right">
                <Badge state={isBroken(constraint) ? "negative" : constraint.matchCount === 0 ? "positive" : undefined}>
                    {`${constraint.impact} ${constraint.level}`}
                </Badge>
            </span>
        </>
    );

    // Nothing to open: a plain row, its chevron column left empty.
    if (constraint.matches.length === 0) {
        return (
            <li className={`${ROW} rounded-md border border-border`}>
                <span />
                <span className="font-medium">{constraint.name}</span>
                {metrics}
            </li>
        );
    }
    return (
        <li className="rounded-md border border-border">
            <details className="group">
                <summary
                    className={`${ROW} hover:bg-viz-tint cursor-pointer list-none rounded-md [&::-webkit-details-marker]:hidden`}
                >
                    <TbChevronRight aria-hidden className="text-viz-muted transition-transform group-open:rotate-90" />
                    <span className="flex flex-col">
                        <span className="font-medium">{constraint.name}</span>
                        <span className="text-primary text-xs">
                            <span className="group-open:hidden">Show {matches}</span>
                            <span className="hidden group-open:inline">Hide {matches}</span>
                        </span>
                    </span>
                    {metrics}
                </summary>
                <ul className="border-border m-0 flex list-none flex-col gap-1 border-t py-2 pr-3 pl-11 text-sm">
                    {constraint.matches.map((match, index) => (
                        <li key={index} className="before:text-viz-muted before:mr-2 before:content-['•']">
                            {match}
                        </li>
                    ))}
                </ul>
            </details>
        </li>
    );
}

/** Turns a failed response into what to do about it. */
async function explain(response: Response): Promise<string> {
    // Community Edition has no score-analysis endpoint at all.
    if (response.status === 404) {
        return "Score analysis is part of Timefold Solver Enterprise. Restart the app with: mvn quarkus:dev -Denterprise";
    }
    // Enterprise without a license answers with a message saying so (TIMEFOLD-20001).
    const body = (await response.json().catch(() => undefined)) as { message?: string } | undefined;
    return `Score analysis failed (HTTP ${response.status}): ${body?.message ?? response.statusText}`;
}
