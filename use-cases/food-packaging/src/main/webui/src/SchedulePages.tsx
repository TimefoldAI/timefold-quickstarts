import { epochMilliOf, indexBy } from "@timefoldai/viz-core";
import { useDataSet } from "@timefoldai/viz-platform";
import {
    Badge,
    DataGate,
    DataTable,
    type DataTableColumn,
    Readout,
    Timeline,
    type TimelineBandProps,
    type TimelineChartOptions,
    type TimelineGroupProps,
    type TimelineItemProps,
    TimelineItemChip,
    TimelineItemMark,
    type TimelineItemTint,
    type TimelineLegendEntry,
    TimelineRowHeader,
} from "@timefoldai/viz-react";
import { type ReactNode, useMemo } from "react";

import JobPopover from "./JobPopover.tsx";
import {
    firstDayWindow,
    formatDateTime,
    formatMinutes,
    hasCleaning,
    isScheduled,
    type Job,
    type JobTiming,
    jobTiming,
    type Operator,
    type PackagingSchedule,
    type PackagingScheduleInput,
    type PackagingScheduleOutput,
    scheduleBounds,
    scheduleOffsetSeconds,
    TIMING_LABELS,
    unassignedOperators,
    weekendSpans,
} from "./packaging.ts";

const HOUR_MILLIS = 60 * 60 * 1000;

const TIMING_TINTS: Record<JobTiming, TimelineItemTint> = {
    "on-time": { variant: "default" },
    "after-ideal-end": { state: "warning" },
    "too-late": { state: "negative" },
    "too-early": { state: "negative" },
};

const JOB_LEGEND: TimelineLegendEntry[] = [
    { id: "job", label: "Production", swatch: "solid", variant: "default" },
    { id: "cleaning", label: "Changeover cleaning", swatch: "solid", variant: "waiting" },
    { id: "late", label: "After ideal end", swatch: "solid", state: "warning" },
    { id: "outside", label: "Outside min start / max end", swatch: "solid", state: "negative" },
    { id: "weekend", label: "Weekend", swatch: "shade", state: "neutral" },
];

const WINDOW_LEGEND: TimelineLegendEntry[] = [
    ...JOB_LEGEND.slice(0, 3),
    { id: "outside", label: "Outside min start / max end, or unassigned", swatch: "solid", state: "negative" },
    { id: "ideal", label: "Min start to ideal end", swatch: "tint", state: "positive" },
    { id: "max", label: "Ideal end to max end", swatch: "tint", state: "warning" },
    JOB_LEGEND[4]!,
];

/** Everything both pages need from the merged schedule, worked out once per schedule. */
function useSchedule() {
    const { mergedData: schedule } = useDataSet<PackagingScheduleInput, PackagingScheduleOutput, PackagingSchedule>();
    return useMemo(() => {
        const offsetSeconds = scheduleOffsetSeconds(schedule);
        const bounds = scheduleBounds(schedule);
        const options: TimelineChartOptions = {
            timeZoneOffsetSeconds: offsetSeconds,
            // Half a day, as the old page's zoomMin, up to the whole schedule.
            zoom: { min: 12 * HOUR_MILLIS, max: Math.max(24 * HOUR_MILLIS, bounds ? bounds.max - bounds.min : 0) },
        };
        return {
            schedule,
            offsetSeconds,
            bounds,
            options,
            weekends: bounds ? weekendSpans(bounds.min, bounds.max, offsetSeconds) : [],
            window: firstDayWindow(schedule),
            products: indexBy(schedule?.products ?? [], (product) => product.id),
            lines: indexBy(schedule?.lines ?? [], (line) => line.id),
            operators: indexBy(schedule?.operators ?? [], (operator) => operator.id),
        };
    }, [schedule]);
}

type ScheduleContext = ReturnType<typeof useSchedule>;

function weekendBands(context: ScheduleContext, groupId: string): TimelineBandProps[] {
    return context.weekends.map((span, i) => ({
        id: `${groupId}-weekend-${i}`,
        group: groupId,
        start: span.start,
        end: span.end,
        state: "neutral",
        fill: "shade",
    }));
}

/** A job's production bar and the changeover cleaning in front of it, on the row `group`. */
function jobItems(context: ScheduleContext, job: Job, group: string, chipLabel: string): TimelineItemProps[] {
    const popover = (
        <JobPopover
            job={job}
            productName={context.products.get(job.productId)?.name}
            lineName={job.lineId ? context.lines.get(job.lineId)?.name : undefined}
            offsetSeconds={context.offsetSeconds}
        />
    );
    const leading = job.pinned ? <TimelineItemMark variant="pinned" /> : undefined;
    if (!isScheduled(job)) {
        // As the old page did: an unassigned job is drawn at its min start, so its row still shows something.
        const start = epochMilliOf(job.minStartTime);
        return [{
            id: job.id,
            group,
            start,
            end: start + job.durationMinutes * 60_000,
            state: "negative",
            label: `${job.name}, unassigned`,
            statusLabel: "is unassigned",
            popover,
            children: <TimelineItemChip label="Unassigned" leading={leading} />,
        }];
    }
    const timing = jobTiming(job);
    const items: TimelineItemProps[] = [];
    if (hasCleaning(job)) {
        items.push({
            id: `${job.id}-cleaning`,
            group,
            start: job.startCleaningDateTime,
            end: job.startProductionDateTime,
            variant: "waiting",
            label: `Cleaning before ${job.name}`,
            popover,
            children: <TimelineItemChip label="Cleaning" />,
        });
    }
    items.push({
        id: job.id,
        group,
        start: job.startProductionDateTime,
        end: job.endDateTime,
        ...TIMING_TINTS[timing],
        label: job.name,
        statusLabel: timing === "on-time" ? undefined : TIMING_LABELS[timing].toLowerCase(),
        popover,
        children: (
            <TimelineItemChip
                label={chipLabel}
                time={formatDateTime(job.startProductionDateTime, context.offsetSeconds).slice(11)}
                leading={leading}
            />
        ),
    });
    return items;
}

function Summary({ schedule }: { schedule: PackagingSchedule | undefined }) {
    const scheduled = schedule?.jobs.filter(isScheduled) ?? [];
    const timings = scheduled.map(jobTiming);
    const outside = timings.filter((timing) => timing === "too-late" || timing === "too-early").length;
    const late = timings.filter((timing) => timing === "after-ideal-end").length;
    return (
        <div className="flex flex-wrap items-center gap-3">
            <Readout>{schedule?.jobs.length} jobs</Readout>
            <Readout>{schedule?.products.length} products</Readout>
            <Readout>{schedule?.lines.length} lines</Readout>
            <Readout>{schedule?.operators.length} operators</Readout>
            {scheduled.length > 0 && (
                <Readout>
                    {scheduled.length} of {schedule?.jobs.length} jobs scheduled
                </Readout>
            )}
            {late > 0 && <Badge state="warning">{late} after ideal end</Badge>}
            {outside > 0 && <Badge state="negative">{outside} outside min start / max end</Badge>}
        </div>
    );
}

/** The production lines, one row each with its operator, and the jobs each line produces in order. */
export function LinesPage() {
    const context = useSchedule();
    const { schedule } = context;

    const { groups, items, bands } = useMemo(() => {
        const lines = schedule?.lines ?? [];
        const groups: TimelineGroupProps[] = lines.map((line, order) => {
            const operator = line.operatorId ? context.operators.get(line.operatorId) : undefined;
            return {
                id: line.id,
                label: line.name,
                order,
                children: <TimelineRowHeader label={line.name} detail={operator?.name ?? "No operator"} />,
            };
        });
        const items = (schedule?.jobs ?? [])
            .filter(isScheduled)
            .flatMap((job) => jobItems(context, job, job.lineId, job.name));
        const bands = lines.flatMap((line) => weekendBands(context, line.id));
        return { groups, items, bands };
    }, [schedule, context]);

    return (
        <DataGate phase={schedule === undefined ? "loading" : groups.length === 0 ? "empty" : "ready"}>
            <div className="flex flex-col gap-4">
                <Summary schedule={schedule} />
                <Timeline
                    aria-label="Jobs by line"
                    items={items}
                    groups={groups}
                    bands={bands}
                    legend={JOB_LEGEND}
                    options={context.options}
                    bounds={context.bounds ?? "data"}
                    defaultVisibleRange={context.window}
                />
                <Unassigned schedule={schedule} context={context} />
            </div>
        </DataGate>
    );
}

/** One row per job: when it was produced, against the window it should and must be finished in. */
export function JobsPage() {
    const context = useSchedule();
    const { schedule } = context;

    const { groups, items, bands } = useMemo(() => {
        const jobs = schedule?.jobs ?? [];
        const groups: TimelineGroupProps[] = jobs.map((job, order) => ({
            id: job.id,
            label: job.name,
            order,
            children: (
                <TimelineRowHeader
                    label={job.name}
                    detail={job.lineId ? context.lines.get(job.lineId)?.name : "Unassigned"}
                />
            ),
        }));
        const items = jobs.flatMap((job) =>
            jobItems(context, job, job.id, job.lineId ? (context.lines.get(job.lineId)?.name ?? job.lineId) : job.name));
        const bands: TimelineBandProps[] = jobs.flatMap((job) => [
            ...weekendBands(context, job.id),
            {
                id: `${job.id}-ideal`,
                group: job.id,
                start: job.minStartTime,
                end: job.idealEndTime,
                state: "positive" as const,
            },
            {
                id: `${job.id}-max`,
                group: job.id,
                start: job.idealEndTime,
                end: job.maxEndTime,
                state: "warning" as const,
            },
        ]);
        return { groups, items, bands };
    }, [schedule, context]);

    return (
        <DataGate phase={schedule === undefined ? "loading" : groups.length === 0 ? "empty" : "ready"}>
            <div className="flex flex-col gap-4">
                <Summary schedule={schedule} />
                <Timeline
                    aria-label="Jobs and their windows"
                    items={items}
                    groups={groups}
                    bands={bands}
                    legend={WINDOW_LEGEND}
                    options={context.options}
                    bounds={context.bounds ?? "data"}
                    defaultVisibleRange={context.window}
                    pageSize={15}
                    searchable
                />
                <Unassigned schedule={schedule} context={context} />
            </div>
        </DataGate>
    );
}

const SHOWN_JOBS = 25;

/** The jobs without a line and the operators without a line, or a note that there are none. */
function Unassigned({ schedule, context }: { schedule: PackagingSchedule | undefined; context: ScheduleContext }) {
    if (!schedule) return null;
    const jobs = schedule.jobs.filter((job) => !isScheduled(job));
    const operators = unassignedOperators(schedule);
    const at = (iso: string) => formatDateTime(iso, context.offsetSeconds);

    const jobColumns: DataTableColumn<Job>[] = [
        { key: "name", header: "Job", rowHeader: true, cell: (job) => job.name },
        { key: "product", header: "Product", cell: (job) => context.products.get(job.productId)?.name ?? "" },
        { key: "duration", header: "Duration", numeric: true, cell: (job) => formatMinutes(job.durationMinutes) },
        { key: "minStart", header: "Min start", cell: (job) => at(job.minStartTime) },
        { key: "idealEnd", header: "Ideal end", cell: (job) => at(job.idealEndTime) },
        { key: "maxEnd", header: "Max end", cell: (job) => at(job.maxEndTime) },
    ];
    const operatorColumns: DataTableColumn<Operator>[] = [
        { key: "name", header: "Operator", rowHeader: true, cell: (operator) => operator.name },
    ];

    return (
        <>
            <Section title={`Unassigned jobs (${jobs.length})`} done={jobs.length === 0 && "All jobs have been assigned to a line."}>
                <div className="overflow-x-auto">
                    <DataTable columns={jobColumns} rows={jobs.slice(0, SHOWN_JOBS)} rowKey={(job) => job.id} size="sm" />
                </div>
                {jobs.length > SHOWN_JOBS && (
                    <p className="text-sm text-viz-muted">… and {jobs.length - SHOWN_JOBS} more</p>
                )}
            </Section>
            <Section
                title={`Unassigned operators (${operators.length})`}
                done={operators.length === 0 && "All operators are running a line."}
            >
                <DataTable columns={operatorColumns} rows={operators} rowKey={(operator) => operator.id} size="sm" />
            </Section>
        </>
    );
}

function Section({ title, done, children }: { title: string; done: string | false; children: ReactNode }) {
    return (
        <section className="flex flex-col gap-2">
            <h2>{title}</h2>
            {done ? (
                <div>
                    <Badge state="positive">{done}</Badge>
                </div>
            ) : (
                children
            )}
        </section>
    );
}
