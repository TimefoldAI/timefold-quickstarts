import { useDataSet } from "@timefoldai/viz-platform";
import { Alert, AlertDescription, Button, DetailPanel, Label, useDetailPanelLayout } from "@timefoldai/viz-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { TbArrowRight, TbCheck } from "react-icons/tb";

import {
    applyRecommendation,
    type Location,
    nextVisitId,
    planCenter,
    type Recommendation,
    type RoutePlan,
    type RoutePlanInput,
    type RoutePlanOutput,
    toLocalDateTimeInput,
    toModelInput,
    toOffsetDateTime,
    vehicleLabel,
    type VisitInput,
} from "./routePlan.ts";

// POST /v1/route-plans/recommendation, VehicleRoutePlanRecommendationResource. A plain same-origin
// fetch: this panel only exists on the standalone page, which is served by the app's own backend.
const RECOMMENDATION_PATH = "/v1/route-plans/recommendation";

interface Draft {
    name: string;
    latitude: string;
    longitude: string;
    demand: string;
    minStartTime: string;
    maxEndTime: string;
    serviceDurationMinutes: string;
}

type Step =
    | { state: "form" }
    | { state: "loading" }
    | { state: "failed"; message: string }
    | { state: "recommended"; visit: VisitInput; recommendations: Recommendation[]; selected: number };

function newDraft(plan: RoutePlan, id: string): Draft {
    const center = planCenter(plan);
    return {
        name: `Visit ${id}`,
        latitude: center.latitude.toFixed(5),
        longitude: center.longitude.toFixed(5),
        demand: "1",
        // The plan's own window bounds the defaults, so every recommendation is about where the visit
        // fits, not whether it can fit at all.
        minStartTime: toLocalDateTimeInput(plan.startDateTime),
        maxEndTime: toLocalDateTimeInput(plan.endDateTime),
        serviceDurationMinutes: "30",
    };
}

function parseLocation(draft: Draft): Location | null {
    const latitude = Number(draft.latitude);
    const longitude = Number(draft.longitude);
    return draft.latitude !== "" && draft.longitude !== "" && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180
        ? { latitude, longitude }
        : null;
}

function toVisit(draft: Draft, id: string, plan: RoutePlan): VisitInput | null {
    const location = parseLocation(draft);
    const demand = Number.parseInt(draft.demand, 10);
    const duration = Number.parseInt(draft.serviceDurationMinutes, 10);
    if (!location || draft.name.trim() === "" || !(demand >= 0) || !(duration >= 0) || !draft.minStartTime || !draft.maxEndTime) {
        return null;
    }
    return {
        id,
        name: draft.name.trim(),
        location,
        demand,
        minStartTime: toOffsetDateTime(draft.minStartTime, plan.startDateTime),
        maxEndTime: toOffsetDateTime(draft.maxEndTime, plan.startDateTime),
        serviceDurationMinutes: duration,
    };
}

async function explain(response: Response): Promise<string> {
    try {
        const body = (await response.json()) as { message?: string; details?: string };
        return body.message ?? body.details ?? `${response.status} ${response.statusText}`;
    } catch {
        return `${response.status} ${response.statusText}`;
    }
}

/**
 * Adds a visit that is not in the plan yet: the reader describes it, the solver recommends where it
 * best fits, and accepting one splices it into that vehicle's route right here. From then on, Solve
 * submits the edited plan rather than the dataset it started from.
 */
export default function AddVisitPanel({
    open,
    onOpenChange,
    plan,
    onLocationChange,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    plan: RoutePlan;
    onLocationChange: (location: Location | null) => void;
}) {
    const layer = useRef<HTMLDivElement>(null);
    const { placement } = useDetailPanelLayout(layer);

    return (
        <div ref={layer} className="pointer-events-none fixed inset-0 z-10">
            <DetailPanel
                className="pointer-events-auto overflow-y-auto"
                style={placement === "sheet" ? undefined : { top: "5.5rem", maxHeight: "calc(100% - 7rem)", "--viz-detail-panel-width-overlay": "24rem" } as React.CSSProperties}
                open={open}
                onOpenChange={onOpenChange}
                title="New visit"
                placement={placement === "sheet" ? "sheet" : "overlay"}
                initialFocus
            >
                {open && <AddVisitContent plan={plan} onDone={() => onOpenChange(false)} onLocationChange={onLocationChange} />}
            </DetailPanel>
        </div>
    );
}

function AddVisitContent({
    plan,
    onDone,
    onLocationChange,
}: {
    plan: RoutePlan;
    onDone: () => void;
    onLocationChange: (location: Location | null) => void;
}) {
    const { activeDataSet, updateInputData, updateOutputData, updateActiveDataSet } = useDataSet<RoutePlanInput, RoutePlanOutput, RoutePlan>();
    const [id] = useState(() => nextVisitId(plan.visits));
    const [draft, setDraft] = useState<Draft>(() => newDraft(plan, id));
    const [step, setStep] = useState<Step>({ state: "form" });
    const [invalid, setInvalid] = useState(false);

    const location = parseLocation(draft);
    useEffect(() => onLocationChange(location), [location?.latitude, location?.longitude]); // eslint-disable-line react-hooks/exhaustive-deps

    async function recommend() {
        const visit = toVisit(draft, id, plan);
        if (!visit) {
            setInvalid(true);
            return;
        }
        setInvalid(false);
        setStep({ state: "loading" });
        try {
            const response = await fetch(RECOMMENDATION_PATH, {
                method: "POST",
                headers: { "Content-Type": "application/json", Accept: "application/json" },
                body: JSON.stringify({ modelInput: toModelInput(plan, visit), visitId: visit.id }),
            });
            if (!response.ok) {
                setStep({ state: "failed", message: await explain(response) });
                return;
            }
            const recommendations = (await response.json()) as Recommendation[];
            setStep({ state: "recommended", visit, recommendations, selected: 0 });
        } catch (error) {
            setStep({ state: "failed", message: `Getting recommendations failed: ${(error as Error).message}` });
        }
    }

    function accept(visit: VisitInput, recommendation: Recommendation) {
        const { input, output } = applyRecommendation(plan, visit, recommendation.proposition);
        // A local input has no run yet, so the score is unknown until the edited plan is solved again;
        // the output keeps the times the edit left valid. Solve submits the active dataset, which now
        // carries the edited plan, with the dataset's own configuration.
        updateInputData(input, "local");
        updateOutputData(output);
        updateActiveDataSet({ ...(activeDataSet ?? {}), modelInput: input });
        onDone();
    }

    if (step.state === "loading") return <p className="text-viz-muted">Looking for the best places for this visit...</p>;

    if (step.state === "failed") {
        return (
            <div className="flex flex-col gap-3">
                <Alert variant="error">
                    <AlertDescription>{step.message}</AlertDescription>
                </Alert>
                <Button variant="outline" onClick={() => setStep({ state: "form" })}>
                    Back
                </Button>
            </div>
        );
    }

    if (step.state === "recommended") {
        const { visit, recommendations, selected } = step;
        if (recommendations.length === 0) return <p>No place was found for this visit.</p>;
        return (
            <div className="flex flex-col gap-3">
                <fieldset className="flex flex-col gap-2">
                    <legend className="mb-2 font-medium">Where should {visit.name} go?</legend>
                    {recommendations.map((recommendation, index) => (
                        <RecommendationOption
                            key={index}
                            visitName={visit.name}
                            recommendation={recommendation}
                            best={index === 0}
                            checked={index === selected}
                            onSelect={() => setStep({ ...step, selected: index })}
                        />
                    ))}
                </fieldset>
                <div className="flex gap-2">
                    <Button leadingIcon={TbCheck} onClick={() => accept(visit, recommendations[selected]!)}>
                        Accept
                    </Button>
                    <Button variant="outline" onClick={() => setStep({ state: "form" })}>
                        Back
                    </Button>
                </div>
            </div>
        );
    }

    const field = (key: keyof Draft, label: string, type = "text", extra?: Record<string, string>) => (
        <Field label={label}>
            {(inputId) => (
                <input
                    id={inputId}
                    type={type}
                    value={draft[key]}
                    onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
                    aria-invalid={invalid && draft[key] === "" ? true : undefined}
                    className="h-9 w-full rounded-md border border-input bg-background px-2 text-foreground aria-invalid:border-destructive"
                    {...extra}
                />
            )}
        </Field>
    );

    return (
        <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
                event.preventDefault();
                void recommend();
            }}
        >
            <p className="text-sm text-viz-muted">
                The green marker on the map shows where the visit is. Change its coordinates to move it.
            </p>
            {field("name", "Name")}
            <div className="grid grid-cols-2 gap-3">
                {field("latitude", "Latitude", "number", { step: "any", min: "-90", max: "90" })}
                {field("longitude", "Longitude", "number", { step: "any", min: "-180", max: "180" })}
                {field("demand", "Demand", "number", { min: "0", step: "1" })}
                {field("serviceDurationMinutes", "Service (minutes)", "number", { min: "0", step: "1" })}
            </div>
            {field("minStartTime", "Earliest start", "datetime-local")}
            {field("maxEndTime", "Latest end", "datetime-local")}
            {invalid && <p className="text-sm text-destructive">Fill in every field with a valid value.</p>}
            <Button type="submit" trailingIcon={TbArrowRight}>
                Get recommendations
            </Button>
        </form>
    );
}

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
    const id = useId();
    return (
        <div className="flex flex-col gap-1">
            <Label htmlFor={id}>{label}</Label>
            {children(id)}
        </div>
    );
}

function RecommendationOption({
    visitName,
    recommendation,
    best,
    checked,
    onSelect,
}: {
    visitName: string;
    recommendation: Recommendation;
    best: boolean;
    checked: boolean;
    onSelect: () => void;
}) {
    const id = useId();
    const { proposition, scoreAnalysisDiff } = recommendation;
    // A null proposition is the solver saying the visit is better left off every route.
    const label = proposition == null
        ? `Leave ${visitName} unassigned`
        : `${vehicleLabel(proposition.vehicleId)}, stop ${proposition.index + 1}`;
    const constraints = scoreAnalysisDiff?.constraints ?? [];
    return (
        <div className="rounded-md border border-border p-2">
            <div className="flex items-start gap-2">
                <input id={id} type="radio" name="recommendation" checked={checked} onChange={onSelect} className="mt-1" />
                <label htmlFor={id} className="flex flex-1 flex-col items-start text-left">
                    <span className="font-medium">
                        {label}
                        {best && " (best)"}
                    </span>
                    <span className="font-mono text-sm text-viz-muted">{scoreAnalysisDiff?.score ?? "?"}</span>
                </label>
            </div>
            <details className="mt-1 text-sm">
                <summary className="cursor-pointer text-viz-muted">Score difference per constraint</summary>
                {constraints.length === 0 ? (
                    <p className="mt-1">This recommendation changes no constraint.</p>
                ) : (
                    <ul className="mt-1 flex flex-col gap-1">
                        {constraints.map((constraint) => (
                            <li key={constraint.name}>
                                <span className="font-medium">{constraint.name}</span>: {constraint.score} ({constraint.matchCount}{" "}
                                {constraint.matchCount === 1 ? "match" : "matches"})
                            </li>
                        ))}
                    </ul>
                )}
            </details>
        </div>
    );
}
