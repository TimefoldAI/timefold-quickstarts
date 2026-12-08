import { type VizCategory } from "@timefoldai/viz-core";
import { useDataSet } from "@timefoldai/viz-platform";
import {
    Alert,
    AlertTitle,
    Badge,
    DataGate,
    DataTable,
    type DataTableColumn,
    PopoverDataGrid,
    PopoverDataGridItem,
    PopoverFacet,
    PopoverHeader,
    PopoverNote,
    Readout,
    Swatch,
    Timeline,
    type TimelineBandProps,
    type TimelineGroupProps,
    type TimelineItemProps,
    TimelineItemChip,
    TimelineRowHeader,
} from "@timefoldai/viz-react";
import { type ReactNode, useMemo } from "react";

import {
    calendarWindow,
    categoryColor,
    countWorkdays,
    type Crew,
    crewCategories,
    DAY_MILLIS,
    formatWorkdays,
    isAssigned,
    type Job,
    jobEndDate,
    type MaintenanceSchedule,
    type MaintenanceScheduleInput,
    type MaintenanceScheduleOutput,
    tagCategories,
    toEpochMillis,
    weekendSpans,
    windowWarnings,
} from "./schedule.ts";

/** The two ways the old page read the schedule, one page each. */
export type ScheduleView = "by-crew" | "by-job";

export const VIEWS: { value: ScheduleView; label: string }[] = [
    { value: "by-crew", label: "By crew" },
    { value: "by-job", label: "By job" },
];

// The old page would not zoom in past three days.
const TIMELINE_OPTIONS = { autoScaleAxis: true, zoom: { min: 3 * DAY_MILLIS, max: 366 * DAY_MILLIS } };

interface Colors {
    tags: Map<string, VizCategory>;
    crews: Map<string, VizCategory>;
}

/**
 * The schedule read the way the old page's tabs did: "By crew" puts each crew on
 * a row with its jobs as bars; "By job" puts each job on a row over its ready,
 * ideal-end and due window. Both list the jobs without a crew below the chart.
 */
export default function SchedulePage({ view }: { view: ScheduleView }) {
    const { mergedData: schedule } = useDataSet<MaintenanceScheduleInput, MaintenanceScheduleOutput, MaintenanceSchedule>();

    const { jobs, crews, colors, window, unassigned } = useMemo(() => {
        const jobs = schedule?.jobs ?? [];
        const crews = schedule?.crews ?? [];
        const colors: Colors = { tags: tagCategories(jobs), crews: crewCategories(crews) };
        return {
            jobs,
            crews,
            colors,
            window: calendarWindow(schedule?.workCalendar),
            unassigned: jobs.filter((job) => !isAssigned(job)),
        };
    }, [schedule]);

    const warned = jobs.filter((job) => windowWarnings(job).length > 0).length;

    return (
        <DataGate phase={schedule === undefined ? "loading" : jobs.length === 0 ? "empty" : "ready"}>
            <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center gap-3">
                    <Readout>{jobs.length} jobs</Readout>
                    <Readout>{crews.length} crews</Readout>
                    <Readout>{formatWorkdays(countWorkdays(schedule?.workCalendar))}</Readout>
                    {unassigned.length > 0 && <Badge state="warning">{unassigned.length} unassigned</Badge>}
                    {warned > 0 && <Badge state="negative">{warned} outside their window</Badge>}
                </div>
                {view === "by-crew" ? (
                    <ByCrewTimeline jobs={jobs} crews={crews} colors={colors} window={window} />
                ) : (
                    <ByJobTimeline jobs={jobs} crews={crews} colors={colors} window={window} />
                )}
                <UnassignedJobs jobs={unassigned} colors={colors} />
            </div>
        </DataGate>
    );
}

interface TimelineViewProps {
    jobs: Job[];
    crews: Crew[];
    colors: Colors;
    window: { start: number; end: number } | undefined;
}

/** A job's bar from its start (or ready date, while unassigned) to its end, at least a day wide. */
function jobSpan(job: Job): { start: number; end: number } | undefined {
    const start = toEpochMillis(job.startDate ?? job.minStartDate);
    const end = toEpochMillis(jobEndDate(job));
    if (start === undefined || end === undefined) return undefined;
    return { start, end: Math.max(end, start + DAY_MILLIS) };
}

/** Weekends are shaded on every row, as the old page shaded them on its time axis. */
function weekendBands(rowIds: string[], window: TimelineViewProps["window"]): TimelineBandProps[] {
    const spans = weekendSpans(window);
    return rowIds.flatMap((rowId) =>
        spans.map((span) => ({
            id: `${rowId}-weekend-${span.start}`,
            group: rowId,
            start: span.start,
            end: span.end,
            state: "neutral" as const,
            fill: "shade" as const,
        })),
    );
}

function ByCrewTimeline({ jobs, crews, colors, window }: TimelineViewProps) {
    const { items, groups, bands } = useMemo(() => {
        const crewById = new Map(crews.map((crew) => [crew.id, crew]));
        const groups: TimelineGroupProps[] = crews.map((crew, order) => {
            const crewJobs = jobs.filter((job) => isAssigned(job) && job.crewId === crew.id);
            return {
                id: crew.id,
                label: crew.name,
                order,
                children: (
                    <TimelineRowHeader
                        label={crew.name}
                        detail={`${crewJobs.length} ${crewJobs.length === 1 ? "job" : "jobs"}`}
                        leading={<Swatch color={categoryColor(colors.crews.get(crew.id))} />}
                    />
                ),
            };
        });

        const items: TimelineItemProps[] = jobs.flatMap((job) => {
            const crew = job.crewId ? crewById.get(job.crewId) : undefined;
            const span = jobSpan(job);
            if (!isAssigned(job) || !crew || !span) return [];
            const warnings = windowWarnings(job);
            const firstTag = job.tags?.[0];
            return [{
                id: job.id,
                group: crew.id,
                ...span,
                label: job.name,
                ...(warnings.length > 0 ? { state: "negative" as const, statusLabel: warnings.join(", ") } : {}),
                popover: <JobPopover job={job} crew={crew} colors={colors} />,
                children: (
                    <TimelineItemChip
                        label={job.name}
                        leading={firstTag ? <Swatch color={categoryColor(colors.tags.get(firstTag))} /> : undefined}
                    />
                ),
            }];
        });

        return { items, groups, bands: weekendBands(crews.map((crew) => crew.id), window) };
    }, [jobs, crews, colors, window]);

    return (
        <>
            <TagLegend colors={colors} note="Each job's swatch is its first tag; jobs sharing a tag should not overlap." />
            <Timeline
                aria-label="Jobs by crew"
                items={items}
                groups={groups}
                bands={bands}
                legend={[
                    { id: "outside", label: "Outside its window", state: "negative" },
                    { id: "weekend", label: "Weekend", swatch: "shade", state: "neutral" },
                ]}
                options={TIMELINE_OPTIONS}
                defaultVisibleRange={window}
                bounds={window ? { min: window.start, max: window.end } : "data"}
                pageSize={15}
            />
        </>
    );
}

function ByJobTimeline({ jobs, crews, colors, window }: TimelineViewProps) {
    const { items, groups, bands } = useMemo(() => {
        const crewById = new Map(crews.map((crew) => [crew.id, crew]));
        const groups: TimelineGroupProps[] = jobs.map((job, order) => ({
            id: job.id,
            label: job.name,
            order,
            popover: <JobPopover job={job} crew={job.crewId ? crewById.get(job.crewId) : undefined} colors={colors} />,
            children: (
                <TimelineRowHeader label={job.name} detail={formatWorkdays(job.durationInDays)}>
                    <TagBadges job={job} colors={colors} />
                </TimelineRowHeader>
            ),
        }));

        const items: TimelineItemProps[] = jobs.flatMap((job) => {
            const span = jobSpan(job);
            if (!span) return [];
            const crew = isAssigned(job) && job.crewId ? crewById.get(job.crewId) : undefined;
            const warnings = crew ? windowWarnings(job) : ["Unassigned"];
            return [{
                id: job.id,
                group: job.id,
                ...span,
                label: crew?.name ?? "Unassigned",
                ...(warnings.length > 0 ? { state: "negative" as const, statusLabel: warnings.join(", ") } : {}),
                popover: <JobPopover job={job} crew={crew} colors={colors} />,
                children: (
                    <TimelineItemChip
                        label={crew?.name ?? "Unassigned"}
                        leading={crew ? <Swatch color={categoryColor(colors.crews.get(crew.id))} /> : undefined}
                    />
                ),
            }];
        });

        // The green band runs from ready to the ideal end date, the orange one from there to the due date.
        const windowBands: TimelineBandProps[] = jobs.flatMap((job) => {
            const ready = toEpochMillis(job.minStartDate);
            const ideal = toEpochMillis(job.idealEndDate);
            const due = toEpochMillis(job.maxEndDate);
            const bands: TimelineBandProps[] = [];
            if (ready !== undefined && ideal !== undefined && ideal > ready) {
                bands.push({ id: `${job.id}-ideal`, group: job.id, start: ready, end: ideal, state: "positive" });
            }
            if (ideal !== undefined && due !== undefined && due > ideal) {
                bands.push({ id: `${job.id}-due`, group: job.id, start: ideal, end: due, state: "warning" });
            }
            return bands;
        });

        return { items, groups, bands: [...weekendBands(jobs.map((job) => job.id), window), ...windowBands] };
    }, [jobs, crews, colors, window]);

    return (
        <>
            <ul className="flex flex-wrap items-center gap-4 text-sm" aria-label="Crews">
                {crews.map((crew) => (
                    <li key={crew.id} className="flex items-center gap-2">
                        <Swatch color={categoryColor(colors.crews.get(crew.id))} />
                        {crew.name}
                    </li>
                ))}
            </ul>
            <Timeline
                aria-label="Jobs and their windows"
                items={items}
                groups={groups}
                bands={bands}
                legend={[
                    { id: "ideal", label: "Ready to ideal end", state: "positive" },
                    { id: "due", label: "Ideal end to due", state: "warning" },
                    { id: "outside", label: "Unassigned or outside its window", state: "negative" },
                    { id: "weekend", label: "Weekend", swatch: "shade", state: "neutral" },
                ]}
                options={TIMELINE_OPTIONS}
                defaultVisibleRange={window}
                bounds={window ? { min: window.start, max: window.end } : "data"}
                pageSize={15}
                searchable
            />
        </>
    );
}

function TagLegend({ colors, note }: { colors: Colors; note: ReactNode }) {
    return (
        <div className="flex flex-col gap-1">
            <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm" aria-label="Tags">
                {[...colors.tags].map(([tag, category]) => (
                    <li key={tag} className="flex items-center gap-2">
                        <Swatch color={categoryColor(category)} />
                        {tag}
                    </li>
                ))}
            </ul>
            <p className="text-sm text-viz-muted">{note}</p>
        </div>
    );
}

function TagBadges({ job, colors }: { job: Job; colors: Colors }) {
    return (
        <>
            {(job.tags ?? []).map((tag) => (
                <Badge key={tag} category={colors.tags.get(tag)}>{tag}</Badge>
            ))}
        </>
    );
}

function JobPopover({ job, crew, colors }: { job: Job; crew: Crew | undefined; colors: Colors }) {
    const warnings = windowWarnings(job);
    return (
        <>
            <PopoverHeader subtitle={formatWorkdays(job.durationInDays)}>{job.name}</PopoverHeader>
            <PopoverDataGrid>
                <PopoverDataGridItem label="Crew" value={crew?.name ?? "Unassigned"} />
                {isAssigned(job) && <PopoverDataGridItem label="Start" value={job.startDate!} />}
                {isAssigned(job) && <PopoverDataGridItem label="End" value={jobEndDate(job)} />}
                <PopoverDataGridItem label="Ready" value={job.minStartDate} />
                <PopoverDataGridItem label="Ideal end" value={job.idealEndDate} />
                <PopoverDataGridItem label="Due" value={job.maxEndDate} />
            </PopoverDataGrid>
            {(job.tags ?? []).length > 0 && (
                <PopoverFacet label="Tags">
                    <span className="flex flex-wrap gap-1">
                        <TagBadges job={job} colors={colors} />
                    </span>
                </PopoverFacet>
            )}
            {warnings.length > 0 && <PopoverNote>{warnings.join(". ")}.</PopoverNote>}
        </>
    );
}

function UnassignedJobs({ jobs, colors }: { jobs: Job[]; colors: Colors }) {
    if (jobs.length === 0) {
        return (
            <Alert variant="success">
                <AlertTitle>All jobs have been assigned!</AlertTitle>
            </Alert>
        );
    }

    const sorted = jobs.toSorted((a, b) => a.minStartDate.localeCompare(b.minStartDate) || a.name.localeCompare(b.name));
    const columns: DataTableColumn<Job>[] = [
        { key: "name", header: "Job", rowHeader: true, cell: (job) => job.name },
        { key: "duration", header: "Duration", numeric: true, cell: (job) => formatWorkdays(job.durationInDays), value: (job) => job.durationInDays },
        { key: "ready", header: "Ready", cell: (job) => job.minStartDate },
        { key: "ideal", header: "Ideal end", cell: (job) => job.idealEndDate },
        { key: "due", header: "Due", cell: (job) => job.maxEndDate },
        {
            key: "tags",
            header: "Tags",
            cell: (job) => (
                <span className="flex flex-wrap gap-1">
                    <TagBadges job={job} colors={colors} />
                </span>
            ),
            value: (job) => (job.tags ?? []).join(", "),
        },
    ];

    return (
        <section className="flex flex-col gap-2">
            <h2>Unassigned jobs ({jobs.length})</h2>
            <div className="overflow-x-auto">
                <DataTable columns={columns} rows={sorted} rowKey={(job) => job.id} size="sm" />
            </div>
        </section>
    );
}
