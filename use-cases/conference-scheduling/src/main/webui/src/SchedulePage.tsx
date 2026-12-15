import { indexBy, type VizCategory } from "@timefoldai/viz-core";
import { useDataSet } from "@timefoldai/viz-platform";
import { Badge, DataGate, DataTable, type DataTableColumn, Readout, Swatch } from "@timefoldai/viz-react";
import { useMemo } from "react";

import {
    categoriesOf,
    compareCodes,
    compareTimeslots,
    distinctSorted,
    formatTimeslot,
    isAssigned,
    type Room,
    type Schedule,
    type ScheduleInput,
    type ScheduleOutput,
    type Talk,
    type Timeslot,
} from "./schedule.ts";

interface Axis {
    key: string;
    label: string;
}

/**
 * One way of reading the schedule: a grid of rows by columns, each assigned
 * talk placed in one or more cells, and its card tinted by one of its values.
 */
export interface ScheduleView {
    value: string;
    label: string;
    /** The header of the row-header column. */
    rowTitle: string;
    rows: (schedule: Schedule, timeslots: Timeslot[]) => Axis[];
    columns: (schedule: Schedule, timeslots: Timeslot[]) => Axis[];
    /** The [row, column] cells an assigned talk shows up in. */
    cells: (talk: Talk) => [string, string][];
    /** The value a talk's card is tinted by, and the values to hand out colours over. */
    colourKey: (talk: Talk) => string;
    colourKeys: (schedule: Schedule) => string[];
    /** Whether the colours need a legend; when the tint is the row itself, the rows already say it. */
    legend: boolean;
    /** Whether a card names the talk's room (not when the column already does). */
    showRoom: boolean;
}

const timeslotAxis = (_: Schedule, timeslots: Timeslot[]) =>
    timeslots.map((timeslot) => ({ key: timeslot.id, label: formatTimeslot(timeslot) }));

/** A view with one row per tag value and one column per timeslot, a talk showing up once per tag it carries. */
function byTags(value: string, label: string, rowTitle: string, tags: (talk: Talk) => string[]): ScheduleView {
    return {
        value,
        label,
        rowTitle,
        rows: (schedule) => distinctSorted(schedule.talks.flatMap(tags)).map((tag) => ({ key: tag, label: tag })),
        columns: timeslotAxis,
        cells: (talk) => tags(talk).map((tag) => [tag, talk.timeslotId!]),
        colourKey: (talk) => tags(talk)[0] ?? "",
        colourKeys: (schedule) => schedule.talks.flatMap(tags),
        legend: false,
        showRoom: true,
    };
}

const talkTypeColours = {
    colourKey: (talk: Talk) => talk.talkTypeName,
    colourKeys: (schedule: Schedule) => schedule.talks.map((talk) => talk.talkTypeName),
    legend: true,
};

export const VIEWS: ScheduleView[] = [
    {
        value: "rooms",
        label: "By room",
        rowTitle: "Timeslot",
        rows: timeslotAxis,
        columns: (schedule) =>
            [...schedule.rooms].sort((a, b) => a.id.localeCompare(b.id)).map((room) => ({ key: room.id, label: room.name })),
        cells: (talk) => [[talk.timeslotId!, talk.roomId!]],
        ...talkTypeColours,
        showRoom: false,
    },
    {
        value: "speakers",
        label: "By speaker",
        rowTitle: "Speaker",
        rows: (schedule) =>
            [...schedule.speakers]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((speaker) => ({ key: speaker.id, label: speaker.name })),
        columns: timeslotAxis,
        cells: (talk) => talk.speakerIds.map((speakerId) => [speakerId, talk.timeslotId!]),
        ...talkTypeColours,
        showRoom: true,
    },
    byTags("theme-tracks", "By theme track", "Theme track", (talk) => talk.themeTrackTags ?? []),
    byTags("sectors", "By sector", "Sector", (talk) => talk.sectorTags ?? []),
    byTags("audience-types", "By audience type", "Audience type", (talk) => talk.audienceTypes ?? []),
    byTags("audience-levels", "By audience level", "Audience level", (talk) => [`Level ${talk.audienceLevel}`]),
];

interface GridRow {
    axis: Axis;
    talksIn: (columnKey: string) => Talk[];
}

export default function SchedulePage({ view }: { view: ScheduleView }) {
    const { mergedData: schedule } = useDataSet<ScheduleInput, ScheduleOutput, Schedule>();

    const { rows, columns, unassigned, roomById, speakerNameById, categories } = useMemo(() => {
        if (!schedule) {
            return { rows: [], columns: [], unassigned: [], roomById: new Map(), speakerNameById: new Map(), categories: new Map() };
        }
        const timeslots = [...schedule.timeslots].sort(compareTimeslots);
        const talks = [...schedule.talks].sort(compareCodes);
        const cells = new Map<string, Talk[]>();
        for (const talk of talks.filter(isAssigned)) {
            for (const [rowKey, columnKey] of view.cells(talk)) {
                const key = `${rowKey}\u0000${columnKey}`;
                cells.set(key, [...(cells.get(key) ?? []), talk]);
            }
        }
        return {
            rows: view.rows(schedule, timeslots).map((axis) => ({
                axis,
                talksIn: (columnKey: string) => cells.get(`${axis.key}\u0000${columnKey}`) ?? [],
            })),
            columns: view.columns(schedule, timeslots),
            unassigned: talks.filter((talk) => !isAssigned(talk)),
            roomById: indexBy(schedule.rooms, (room) => room.id) as Map<string, Room>,
            speakerNameById: new Map(schedule.speakers.map((speaker) => [speaker.id, speaker.name])),
            categories: categoriesOf(view.colourKeys(schedule)),
        };
    }, [schedule, view]);

    const card = (talk: Talk) => (
        <TalkCard
            key={talk.code}
            talk={talk}
            category={categories.get(view.colourKey(talk)) ?? 1}
            speakers={talk.speakerIds.map((id) => speakerNameById.get(id) ?? id).join(", ")}
            room={view.showRoom ? roomById.get(talk.roomId ?? "") : undefined}
        />
    );

    const tableColumns: DataTableColumn<GridRow>[] = [
        { key: "row", header: view.rowTitle, rowHeader: true, cell: (row) => row.axis.label },
        ...columns.map((column) => ({
            key: column.key,
            header: column.label,
            cell: (row: GridRow) => <div className="flex min-w-48 flex-col gap-1">{row.talksIn(column.key).map(card)}</div>,
        })),
    ];

    return (
        <DataGate phase={schedule === undefined ? "loading" : schedule.talks.length === 0 ? "empty" : "ready"}>
            <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center gap-3">
                    <Readout>{schedule?.talks.length} talks</Readout>
                    <Readout>{schedule?.speakers.length} speakers</Readout>
                    <Readout>{schedule?.timeslots.length} timeslots</Readout>
                    <Readout>{schedule?.rooms.length} rooms</Readout>
                    {unassigned.length > 0 ? (
                        <Badge state="warning">{unassigned.length} unassigned</Badge>
                    ) : (
                        <Badge state="positive">All talks assigned</Badge>
                    )}
                </div>
                {view.legend && categories.size > 0 && (
                    <ul className="flex flex-wrap items-center gap-4 text-sm" aria-label="Talk types">
                        {[...categories].map(([talkType, category]) => (
                            <li key={talkType} className="flex items-center gap-2">
                                <Swatch color={`var(--viz-cat-${category})`} />
                                {talkType}
                            </li>
                        ))}
                    </ul>
                )}
                <div className="overflow-x-auto">
                    <DataTable columns={tableColumns} rows={rows} rowKey={(row) => row.axis.key} />
                </div>
                {unassigned.length > 0 && (
                    <section className="flex flex-col gap-2">
                        <h2>Unassigned talks</h2>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">{unassigned.map(card)}</div>
                    </section>
                )}
            </div>
        </DataGate>
    );
}

/** One talk, tinted by the view's colour key so the same value reads as one colour across the grid. */
function TalkCard({ talk, category, speakers, room }: { talk: Talk; category: VizCategory; speakers: string; room?: Room }) {
    const tint = `var(--viz-cat-${category})`;
    return (
        <div
            className="rounded-md px-2 py-1 text-sm"
            style={{ borderLeft: `4px solid ${tint}`, background: `color-mix(in oklab, ${tint} 14%, transparent)` }}
        >
            <div className="font-medium">
                {talk.code}: {talk.title}
            </div>
            <div className="text-viz-muted">
                <em>by {speakers || "no speaker"}</em>
                {room && ` · ${room.name}`}
            </div>
        </div>
    );
}
