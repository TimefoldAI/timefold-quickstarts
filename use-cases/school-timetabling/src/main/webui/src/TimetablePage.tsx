import { indexBy, type VizCategory } from "@timefoldai/viz-core";
import { useDataSet } from "@timefoldai/viz-platform";
import { Badge, DataGate, DataTable, type DataTableColumn, Readout } from "@timefoldai/viz-react";
import { useMemo } from "react";

import {
    compareTimeslots,
    formatTimeslot,
    isAssigned,
    type Lesson,
    type Room,
    subjectCategories,
    type Timeslot,
    type Timetable,
    type TimetableInput,
    type TimetableOutput,
} from "./timetable.ts";

/** One way of reading the timetable: timeslots down, one property of a lesson across. */
export interface TimetableView {
    value: string;
    label: string;
    columns: (timetable: Timetable) => { key: string; label: string }[];
    columnKey: (lesson: Lesson) => string | null | undefined;
}

function distinct(values: string[]) {
    return [...new Set(values)].sort().map((value) => ({ key: value, label: value }));
}

export const VIEWS: TimetableView[] = [
    {
        value: "rooms",
        label: "By room",
        columns: (timetable) => timetable.rooms.map((room) => ({ key: room.id, label: room.name })),
        columnKey: (lesson) => lesson.roomId,
    },
    {
        value: "teachers",
        label: "By teacher",
        columns: (timetable) => distinct(timetable.lessons.map((lesson) => lesson.teacher)),
        columnKey: (lesson) => lesson.teacher,
    },
    {
        value: "student-groups",
        label: "By student group",
        columns: (timetable) => distinct(timetable.lessons.map((lesson) => lesson.studentGroup)),
        columnKey: (lesson) => lesson.studentGroup,
    },
];

interface TimeslotRow {
    timeslot: Timeslot;
    lessonsIn: (columnKey: string) => Lesson[];
}

export default function TimetablePage({ view }: { view: TimetableView }) {
    const { mergedData: timetable } = useDataSet<TimetableInput, TimetableOutput, Timetable>();

    const { rows, columns, unassigned, roomById, categories } = useMemo(() => {
        const lessons = timetable?.lessons ?? [];
        const cells = new Map<string, Lesson[]>();
        for (const lesson of lessons.filter(isAssigned)) {
            const key = `${lesson.timeslotId}\u0000${view.columnKey(lesson)}`;
            cells.set(key, [...(cells.get(key) ?? []), lesson]);
        }
        const rows: TimeslotRow[] = [...(timetable?.timeslots ?? [])].sort(compareTimeslots).map((timeslot) => ({
            timeslot,
            lessonsIn: (columnKey) => cells.get(`${timeslot.id}\u0000${columnKey}`) ?? [],
        }));
        return {
            rows,
            columns: timetable ? view.columns(timetable) : [],
            unassigned: lessons.filter((lesson) => !isAssigned(lesson)),
            roomById: indexBy(timetable?.rooms ?? [], (room) => room.id),
            categories: subjectCategories(lessons),
        };
    }, [timetable, view]);

    const card = (lesson: Lesson) => (
        <LessonCard
            key={lesson.id}
            lesson={lesson}
            category={categories.get(lesson.subject) ?? 1}
            // In the "By room" view the column already says which room.
            room={view.value === "rooms" ? undefined : roomById.get(lesson.roomId ?? "")}
        />
    );

    const tableColumns: DataTableColumn<TimeslotRow>[] = [
        { key: "timeslot", header: "Timeslot", rowHeader: true, cell: (row) => formatTimeslot(row.timeslot) },
        ...columns.map((column) => ({
            key: column.key,
            header: column.label,
            cell: (row: TimeslotRow) => <div className="flex flex-col gap-1">{row.lessonsIn(column.key).map(card)}</div>,
        })),
    ];

    return (
        <DataGate phase={timetable === undefined ? "loading" : rows.length === 0 ? "empty" : "ready"}>
            <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center gap-3">
                    <Readout>{timetable?.lessons.length} lessons</Readout>
                    <Readout>{timetable?.rooms.length} rooms</Readout>
                    <Readout>{timetable?.timeslots.length} timeslots</Readout>
                    {unassigned.length > 0 && <Badge state="warning">{unassigned.length} unassigned</Badge>}
                </div>
                <div className="overflow-x-auto">
                    <DataTable columns={tableColumns} rows={rows} rowKey={(row) => row.timeslot.id} />
                </div>
                {unassigned.length > 0 && (
                    <section className="flex flex-col gap-2">
                        <h2>Unassigned lessons</h2>
                        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">{unassigned.map(card)}</div>
                    </section>
                )}
            </div>
        </DataGate>
    );
}

/** One lesson, tinted by subject so the same subject reads as one colour across the grid. */
function LessonCard({ lesson, category, room }: { lesson: Lesson; category: VizCategory; room?: Room }) {
    const tint = `var(--viz-cat-${category})`;
    return (
        <div
            className="rounded-md px-2 py-1 text-sm"
            style={{ borderLeft: `4px solid ${tint}`, background: `color-mix(in oklab, ${tint} 14%, transparent)` }}
        >
            <div className="font-medium">{lesson.subject}</div>
            <div className="text-viz-muted">
                <em>by {lesson.teacher}</em> · {lesson.studentGroup}
                {room && ` · ${room.name}`}
            </div>
        </div>
    );
}
