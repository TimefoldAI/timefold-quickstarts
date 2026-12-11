import { indexBy, type VizCategory } from "@timefoldai/viz-core";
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
    PopoverDivider,
    PopoverFacet,
    PopoverHeader,
    PopoverValue,
    Readout,
    ShowAllButton,
    Swatch,
    Timeline,
    type TimelineBandProps,
    type TimelineGroupProps,
    type TimelineItemProps,
    TimelineItemChip,
    TimelineItemMark,
    type TimelineLegendEntry,
    TimelineRowHeader,
} from "@timefoldai/viz-react";
import { type ReactNode, useMemo, useState } from "react";

import {
    type Allocation,
    capacityLabel,
    dayToMillis,
    type ExecutionMode,
    executionModesById,
    formatDays,
    isScheduled,
    type Job,
    JOB_TYPE_LABEL,
    makespan,
    overbookedDays,
    type ProjectJobSchedule,
    type ProjectJobScheduleInput,
    type ProjectJobScheduleOutput,
    projectCategories,
    projectDelays,
    type Resource,
    resourceOwnerLabel,
    resourceUsage,
    type ScheduledAllocation,
    scheduleOrigin,
    scheduleWindow,
    visibleEndDay,
} from "./schedule.ts";

const DAY_MILLIS = 24 * 60 * 60 * 1000;

// As the old page: one day up to eight weeks, on an axis that picks its own scale as the reader zooms.
const TIMELINE_OPTIONS = {
    timeZoneOffsetSeconds: 0,
    autoScaleAxis: true,
    zoom: { min: DAY_MILLIS, max: 8 * 7 * DAY_MILLIS },
};

const MILESTONE_ENTRY: TimelineLegendEntry = {
    id: "milestone",
    label: "Project source / sink (no duration)",
    swatch: "solid",
    variant: "done",
};

const JOB_LEGEND: TimelineLegendEntry[] = [
    { id: "job", label: "Job", swatch: "solid", variant: "default" },
    MILESTONE_ENTRY,
    { id: "release", label: "Before project release", swatch: "shade", state: "neutral" },
];

const RESOURCE_LEGEND: TimelineLegendEntry[] = [
    { id: "job", label: "Job using the resource", swatch: "solid", variant: "default" },
    { id: "overbooked", label: "Over daily capacity", swatch: "tint", state: "negative" },
];

const tint = (category: VizCategory | undefined) => `var(--viz-cat-${category ?? 1})`;

/** Everything both pages need from the merged schedule, worked out once per schedule. */
function useSchedule() {
    const { mergedData: schedule } = useDataSet<ProjectJobScheduleInput, ProjectJobScheduleOutput, ProjectJobSchedule>();
    return useMemo(() => {
        // Day numbers are drawn from today, as the old page did; the origin is fixed per schedule.
        const origin = scheduleOrigin();
        const window = scheduleWindow(schedule, origin);
        return {
            schedule,
            origin,
            window,
            // Explicit pan limits from the same window: "data" bounds lag a solve's new items by a render, and
            // would clamp the window to the previous makespan as it moves.
            bounds: { min: window.start - 7 * DAY_MILLIS, max: window.end + 7 * DAY_MILLIS },
            jobs: indexBy(schedule?.jobs ?? [], (job) => job.id),
            projects: indexBy(schedule?.projects ?? [], (project) => project.id),
            modes: schedule ? executionModesById(schedule) : new Map<string, ExecutionMode>(),
            categories: projectCategories(schedule?.projects ?? []),
            scheduled: (schedule?.allocations ?? []).filter(isScheduled),
            unscheduled: (schedule?.allocations ?? []).filter((allocation) => !isScheduled(allocation)),
        };
    }, [schedule]);
}

type ScheduleContext = ReturnType<typeof useSchedule>;

function projectSwatch(context: ScheduleContext, job: Job) {
    return <Swatch color={tint(context.categories.get(job.projectId))} />;
}

/** The parts of a job's bar both pages share: its dates, its popover and how it reads. */
function jobItemBase(context: ScheduleContext, allocation: ScheduledAllocation, job: Job) {
    const milestone = job.jobType !== "STANDARD";
    return {
        start: dayToMillis(allocation.startDate, context.origin),
        end: dayToMillis(visibleEndDay(allocation), context.origin),
        variant: milestone ? ("done" as const) : ("default" as const),
        popover: <JobPopover context={context} allocation={allocation} job={job} />,
        leading: allocation.pinned && job.jobType === "STANDARD"
            ? <TimelineItemMark variant="pinned" />
            : projectSwatch(context, job),
    };
}

function ProjectLegend({ context }: { context: ScheduleContext }) {
    return (
        <ul className="flex flex-wrap items-center gap-4 text-sm" aria-label="Projects">
            {(context.schedule?.projects ?? []).map((project) => (
                <li key={project.id} className="flex items-center gap-2">
                    <Swatch color={tint(context.categories.get(project.id))} />
                    Project {project.id}
                </li>
            ))}
            <li className="flex items-center gap-2">
                <TimelineItemMark variant="pinned" />
                Pinned job
            </li>
        </ul>
    );
}

function Summary({ context }: { context: ScheduleContext }) {
    const { schedule, scheduled, unscheduled } = context;
    if (!schedule) return null;
    const end = makespan(schedule);
    const delay = [...projectDelays(schedule).values()].reduce((sum, days) => sum + days, 0);
    return (
        <div className="flex flex-wrap items-center gap-3">
            <Readout>
                {schedule.jobs.length} jobs in {schedule.projects.length} projects
            </Readout>
            <Readout>{schedule.resources.length} resources</Readout>
            {scheduled.length > 0 && (
                <Readout>
                    {scheduled.length} of {schedule.allocations.length} jobs scheduled
                </Readout>
            )}
            {end !== undefined && <Readout>Makespan {formatDays(end)}</Readout>}
            {end !== undefined && (
                delay > 0
                    ? <Badge state="warning">{`Projects delayed ${formatDays(delay)} in total`}</Badge>
                    : <Badge state="positive">No project delay</Badge>
            )}
            {unscheduled.length > 0 && <Badge state="warning">{`${unscheduled.length} unscheduled`}</Badge>}
        </div>
    );
}

function SchedulePage({ context, children }: { context: ScheduleContext; children: ReactNode }) {
    const { schedule } = context;
    return (
        <DataGate phase={schedule === undefined ? "loading" : schedule.jobs.length === 0 ? "empty" : "ready"}>
            <div className="flex flex-col gap-4">
                <Summary context={context} />
                <ProjectLegend context={context} />
                {children}
                <UnscheduledJobs context={context} />
            </div>
        </DataGate>
    );
}

/** One row per job, its bar from start to end day, with the time before its project's release shaded. */
export function ByJobPage() {
    const context = useSchedule();
    const { schedule } = context;

    const { groups, items, bands } = useMemo(() => {
        const jobs = schedule?.jobs ?? [];
        const groups: TimelineGroupProps[] = jobs.map((job, order) => ({
            id: job.id,
            label: `Job ${job.id}`,
            order,
            children: (
                <TimelineRowHeader
                    label={`Job ${job.id}`}
                    detail={`Project ${job.projectId}`}
                    leading={projectSwatch(context, job)}
                    note={job.successorJobIds.length > 0
                        ? `Then ${job.successorJobIds.map((id) => `job ${id}`).join(", ")}`
                        : undefined}
                />
            ),
        }));
        const items: TimelineItemProps[] = context.scheduled.flatMap((allocation) => {
            const job = context.jobs.get(allocation.jobId);
            if (!job) return [];
            // The resources a job uses are in its popover: on the bar they would crowd out the job's name.
            const { leading, ...base } = jobItemBase(context, allocation, job);
            return [{
                ...base,
                id: allocation.id,
                group: job.id,
                label: `Job ${job.id}, ${JOB_TYPE_LABEL[job.jobType]}`,
                children: (
                    <TimelineItemChip
                        label={job.jobType === "STANDARD" ? `Job ${job.id}` : JOB_TYPE_LABEL[job.jobType]}
                        time={job.jobType === "STANDARD" ? formatDays(allocation.endDate - allocation.startDate) : undefined}
                        leading={leading}
                    />
                ),
            }];
        });
        const bands: TimelineBandProps[] = jobs.flatMap((job) => {
            const release = context.projects.get(job.projectId)?.releaseDate ?? 0;
            if (release <= 0) return [];
            return [{
                id: `${job.id}-release`,
                group: job.id,
                start: dayToMillis(-1, context.origin),
                end: dayToMillis(release, context.origin),
                state: "neutral" as const,
                fill: "shade" as const,
            }];
        });
        return { groups, items, bands };
    }, [schedule, context]);

    return (
        <SchedulePage context={context}>
            <Timeline
                aria-label="Jobs by job"
                items={items}
                groups={groups}
                bands={bands}
                legend={JOB_LEGEND}
                options={TIMELINE_OPTIONS}
                // Follows the makespan as the solver improves it; a reader who pans or zooms keeps their window.
                visibleRange={context.window}
                bounds={context.bounds}
                pageSize={15}
                searchable
            />
        </SchedulePage>
    );
}

/** One row per resource, with a bar for every job that uses it; overlapping jobs stack. */
export function ByResourcePage() {
    const context = useSchedule();
    const { schedule } = context;

    const { groups, items, bands } = useMemo(() => {
        const resources = schedule?.resources ?? [];
        const usage = schedule ? resourceUsage(schedule) : new Map<string, number>();
        const overbooked = schedule ? overbookedDays(schedule) : new Map<string, number[]>();
        const groups: TimelineGroupProps[] = resources.map((resource, order) => {
            const used = usage.get(resource.id) ?? 0;
            return {
                id: resource.id,
                label: `Resource ${resource.id}`,
                order,
                popover: <ResourcePopover resource={resource} used={used} />,
                children: (
                    <TimelineRowHeader
                        label={`Resource ${resource.id}`}
                        detail={resourceOwnerLabel(resource)}
                        metric={`${used} / ${capacityLabel(resource)}`}
                        load={[{
                            id: "used",
                            share: Math.min(1, used / resource.capacity),
                            ...(used > resource.capacity ? { state: "negative" as const } : {}),
                        }]}
                    >
                        <Badge>{resource.renewable ? "Renewable" : "Non-renewable"}</Badge>
                    </TimelineRowHeader>
                ),
            };
        });
        const items: TimelineItemProps[] = context.scheduled.flatMap((allocation) => {
            const job = context.jobs.get(allocation.jobId);
            const mode = context.modes.get(allocation.executionModeId);
            if (!job || !mode) return [];
            return mode.resourceRequirements.map((requirement) => {
                const { leading, ...base } = jobItemBase(context, allocation, job);
                return {
                    ...base,
                    id: `${allocation.id}-${requirement.resourceId}`,
                    group: requirement.resourceId,
                    label: `Job ${job.id}, ${requirement.requirement} units of resource ${requirement.resourceId}`,
                    children: (
                        <TimelineItemChip
                            label={`Job ${job.id}`}
                            time={`${requirement.requirement} ${requirement.requirement === 1 ? "unit" : "units"}`}
                            leading={leading}
                        />
                    ),
                };
            });
        });
        const bands: TimelineBandProps[] = [...overbooked].flatMap(([resourceId, days]) =>
            days.map((day) => ({
                id: `${resourceId}-over-${day}`,
                group: resourceId,
                start: dayToMillis(day, context.origin),
                end: dayToMillis(day + 1, context.origin),
                state: "negative" as const,
            })));
        return { groups, items, bands };
    }, [schedule, context]);

    return (
        <SchedulePage context={context}>
            <Timeline
                aria-label="Jobs by resource"
                items={items}
                groups={groups}
                bands={bands}
                legend={RESOURCE_LEGEND}
                options={TIMELINE_OPTIONS}
                // Follows the makespan as the solver improves it; a reader who pans or zooms keeps their window.
                visibleRange={context.window}
                bounds={context.bounds}
                pageSize={15}
            />
        </SchedulePage>
    );
}

const SHOWN_JOBS = 10;

/** The jobs without an execution mode or delay (all of them before a solve), or a note that there are none. */
function UnscheduledJobs({ context }: { context: ScheduleContext }) {
    const [expanded, setExpanded] = useState(false);
    const { unscheduled } = context;
    if (unscheduled.length === 0) {
        return (
            <Alert variant="success">
                <AlertTitle>All jobs have been scheduled!</AlertTitle>
            </Alert>
        );
    }
    const columns: DataTableColumn<Allocation>[] = [
        { key: "job", header: "Job", rowHeader: true, cell: (allocation) => `Job ${allocation.jobId}` },
        {
            key: "project",
            header: "Project",
            cell: (allocation) => {
                const job = context.jobs.get(allocation.jobId);
                return job
                    ? <span className="inline-flex items-center gap-2">{projectSwatch(context, job)}Project {job.projectId}</span>
                    : "";
            },
            value: (allocation) => context.jobs.get(allocation.jobId)?.projectId ?? "",
        },
        {
            key: "type",
            header: "Type",
            cell: (allocation) => {
                const job = context.jobs.get(allocation.jobId);
                return job ? <Badge>{JOB_TYPE_LABEL[job.jobType]}</Badge> : "";
            },
            value: (allocation) => context.jobs.get(allocation.jobId)?.jobType ?? "",
        },
        {
            key: "modes",
            header: "Execution modes",
            cell: (allocation) =>
                (context.jobs.get(allocation.jobId)?.executionModes ?? [])
                    .map((mode) => formatDays(mode.duration))
                    .join(" / "),
        },
        {
            key: "successors",
            header: "Successors",
            cell: (allocation) =>
                (context.jobs.get(allocation.jobId)?.successorJobIds ?? []).map((id) => `Job ${id}`).join(", "),
        },
    ];
    return (
        <section className="flex flex-col gap-2">
            <h2>Unscheduled jobs ({unscheduled.length})</h2>
            <div className="overflow-x-auto">
                <DataTable
                    columns={columns}
                    rows={expanded ? unscheduled : unscheduled.slice(0, SHOWN_JOBS)}
                    rowKey={(allocation) => allocation.id}
                    size="sm"
                />
            </div>
            {unscheduled.length > SHOWN_JOBS && (
                <div>
                    <ShowAllButton expanded={expanded} onExpandedChange={setExpanded} />
                </div>
            )}
        </section>
    );
}

function JobPopover({ context, allocation, job }: { context: ScheduleContext; allocation: ScheduledAllocation; job: Job }) {
    const mode = context.modes.get(allocation.executionModeId);
    const modeIndex = job.executionModes.findIndex((candidate) => candidate.id === allocation.executionModeId);
    return (
        <>
            <PopoverHeader subtitle={`Project ${job.projectId}`}>{`Job ${job.id}`}</PopoverHeader>
            <PopoverDataGrid>
                <PopoverDataGridItem label="Start" value={`Day ${allocation.startDate}`} />
                <PopoverDataGridItem label="End" value={`Day ${allocation.endDate}`} />
                <PopoverDataGridItem label="Duration" value={formatDays(allocation.endDate - allocation.startDate)} />
                <PopoverDataGridItem label="Delay" value={formatDays(allocation.delay)} />
                {job.executionModes.length > 1 && (
                    <PopoverDataGridItem label="Mode" value={`${modeIndex + 1} of ${job.executionModes.length}`} />
                )}
            </PopoverDataGrid>
            <PopoverDivider />
            <PopoverFacet label="Type">
                <span className="flex flex-wrap gap-1">
                    <Badge category={context.categories.get(job.projectId)}>{`Project ${job.projectId}`}</Badge>
                    <Badge>{JOB_TYPE_LABEL[job.jobType]}</Badge>
                    {allocation.pinned && <Badge>Pinned</Badge>}
                </span>
            </PopoverFacet>
            {(mode?.resourceRequirements.length ?? 0) > 0 && (
                <PopoverFacet label="Uses">
                    <PopoverValue>
                        {mode!.resourceRequirements
                            .map((requirement) => `Resource ${requirement.resourceId}: ${requirement.requirement}`)
                            .join(", ")}
                    </PopoverValue>
                </PopoverFacet>
            )}
            {job.successorJobIds.length > 0 && (
                <PopoverFacet label="Successors">
                    <PopoverValue>{job.successorJobIds.map((id) => `Job ${id}`).join(", ")}</PopoverValue>
                </PopoverFacet>
            )}
        </>
    );
}

function ResourcePopover({ resource, used }: { resource: Resource; used: number }) {
    return (
        <>
            <PopoverHeader subtitle={resourceOwnerLabel(resource)}>{`Resource ${resource.id}`}</PopoverHeader>
            <PopoverDataGrid>
                <PopoverDataGridItem label="Capacity" value={capacityLabel(resource)} />
                <PopoverDataGridItem label={resource.renewable ? "Busiest day" : "Used"} value={used} />
                <PopoverDataGridItem label="Kind" value={resource.renewable ? "Renewable" : "Non-renewable"} />
            </PopoverDataGrid>
            {used > resource.capacity && <Badge state="negative">Over capacity</Badge>}
        </>
    );
}
