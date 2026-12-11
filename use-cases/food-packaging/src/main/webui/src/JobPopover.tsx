import {
    Badge,
    PopoverDataGrid,
    PopoverDataGridItem,
    PopoverDivider,
    PopoverFacet,
    PopoverHeader,
    PopoverValue,
} from "@timefoldai/viz-react";

import {
    formatDateTime,
    formatMinutes,
    hasCleaning,
    isScheduled,
    type Job,
    jobTiming,
    TIMING_LABELS,
} from "./packaging.ts";

/** A job's record, shown in a timeline item's popover: what it packages, when it runs, and its window. */
export default function JobPopover({
    job,
    productName,
    lineName,
    offsetSeconds,
}: {
    job: Job;
    productName?: string;
    lineName?: string;
    offsetSeconds: number;
}) {
    const timing = isScheduled(job) ? jobTiming(job) : undefined;
    return (
        <>
            {/* Demo jobs are named after their product: only say the product when it adds something. */}
            <PopoverHeader subtitle={productName === job.name ? undefined : productName}>{job.name}</PopoverHeader>
            <PopoverDataGrid>
                <PopoverDataGridItem label="Duration" value={formatMinutes(job.durationMinutes)} />
                {hasCleaning(job) && (
                    <PopoverDataGridItem
                        label="Cleaning from"
                        value={formatDateTime(job.startCleaningDateTime, offsetSeconds)}
                    />
                )}
                {isScheduled(job) && (
                    <>
                        <PopoverDataGridItem
                            label="Production"
                            value={formatDateTime(job.startProductionDateTime, offsetSeconds)}
                        />
                        <PopoverDataGridItem label="Done" value={formatDateTime(job.endDateTime, offsetSeconds)} />
                    </>
                )}
                <PopoverDataGridItem label="Min start" value={formatDateTime(job.minStartTime, offsetSeconds)} />
                <PopoverDataGridItem label="Ideal end" value={formatDateTime(job.idealEndTime, offsetSeconds)} />
                <PopoverDataGridItem label="Max end" value={formatDateTime(job.maxEndTime, offsetSeconds)} />
            </PopoverDataGrid>
            <PopoverDivider />
            <PopoverFacet label="Line">
                <PopoverValue>{lineName ?? "Unassigned"}</PopoverValue>
            </PopoverFacet>
            {timing && timing !== "on-time" && (
                <Badge state={timing === "after-ideal-end" ? "warning" : "negative"}>{TIMING_LABELS[timing]}</Badge>
            )}
        </>
    );
}
