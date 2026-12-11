import { indexBy } from "@timefoldai/viz-core";
import { useDataSet } from "@timefoldai/viz-platform";
import {
    Alert,
    AlertTitle,
    Badge,
    DataGate,
    DataTable,
    type DataTableColumn,
    Readout,
    Swatch,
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
import { useMemo } from "react";

import MeetingPopover from "./MeetingPopover.tsx";
import {
    type AssignedMeeting,
    attendees,
    closedSpans,
    firstDayWindow,
    formatClock,
    formatMinutes,
    hasHardIssue,
    isAssigned,
    issueLabels,
    type Meeting,
    meetingIssues,
    type MeetingSchedule,
    type MeetingScheduleInput,
    type MeetingScheduleOutput,
    meetingSpan,
    roomCategories,
    scheduleBounds,
    scheduleOffsetSeconds,
} from "./meetings.ts";

const HOUR_MILLIS = 60 * 60 * 1000;
const DAY_MILLIS = 24 * HOUR_MILLIS;

const ISSUE_LEGEND: TimelineLegendEntry[] = [
    { id: "hard", label: "Hard conflict (room, capacity or required attendee)", swatch: "solid", state: "negative" },
    { id: "medium", label: "Attendance overlap", swatch: "solid", state: "warning" },
    { id: "closed", label: "Outside office hours", swatch: "shade", state: "neutral" },
];

const PERSON_LEGEND: TimelineLegendEntry[] = [
    { id: "required", label: "Required attendee", swatch: "solid", variant: "default" },
    { id: "preferred", label: "Preferred attendee", swatch: "solid", variant: "done" },
    ...ISSUE_LEGEND,
];

const ROOM_LEGEND: TimelineLegendEntry[] = [
    { id: "meeting", label: "Meeting", swatch: "solid", variant: "default" },
    ...ISSUE_LEGEND,
];

const roomColor = (category: number | undefined) => `var(--viz-cat-${category ?? 1})`;

/** Everything both pages need from the merged schedule, worked out once per schedule. */
function useSchedule() {
    const { mergedData: schedule } = useDataSet<MeetingScheduleInput, MeetingScheduleOutput, MeetingSchedule>();
    return useMemo(() => {
        const offsetSeconds = scheduleOffsetSeconds(schedule);
        const bounds = scheduleBounds(schedule);
        const options: TimelineChartOptions = {
            timeZoneOffsetSeconds: offsetSeconds,
            autoScaleAxis: true,
            // One hour, as the old page's zoomMin, up to the whole schedule.
            zoom: { min: HOUR_MILLIS, max: Math.max(DAY_MILLIS, bounds ? bounds.max - bounds.min : 0) },
        };
        return {
            schedule,
            offsetSeconds,
            bounds,
            options,
            closed: bounds ? closedSpans(schedule, bounds) : [],
            window: firstDayWindow(schedule),
            rooms: indexBy(schedule?.rooms ?? [], (room) => room.id),
            people: indexBy(schedule?.people ?? [], (person) => person.id),
            categories: roomCategories(schedule?.rooms ?? []),
            issues: schedule ? meetingIssues(schedule) : new Map(),
        };
    }, [schedule]);
}

type ScheduleContext = ReturnType<typeof useSchedule>;

function closedBands(context: ScheduleContext, groupId: string): TimelineBandProps[] {
    return context.closed.map((span, i) => ({
        id: `${groupId}-closed-${i}`,
        group: groupId,
        start: span.start,
        end: span.end,
        state: "neutral",
        fill: "shade",
    }));
}

/** A meeting's bar on the row `group`; `attendance` is set on a person's row. */
function meetingItem(
    context: ScheduleContext,
    meeting: AssignedMeeting,
    group: string,
    attendance?: "Required" | "Preferred",
): TimelineItemProps {
    const { start, end } = meetingSpan(meeting);
    const issues = context.issues.get(meeting.id);
    const room = context.rooms.get(meeting.roomId);
    const category = context.categories.get(meeting.roomId);
    const tint: TimelineItemTint = hasHardIssue(issues)
        ? { state: "negative" }
        : issues?.preferredConflict
          ? { state: "warning" }
          : { variant: attendance === "Preferred" ? "done" : "default" };
    const statuses = [
        attendance === "Preferred" ? "preferred attendee" : undefined,
        ...issueLabels(issues).map((issue) => issue.label.toLowerCase()),
    ].filter(Boolean);
    return {
        id: `${meeting.id}-${group}`,
        group,
        start,
        end,
        ...tint,
        label: `${meeting.topic}, ${room?.name ?? meeting.roomId}`,
        statusLabel: statuses.length > 0 ? statuses.join(", ") : undefined,
        popover: (
            <MeetingPopover
                meeting={meeting}
                room={room}
                roomCategory={category}
                people={context.people}
                issues={issues}
                offsetSeconds={context.offsetSeconds}
                attendance={attendance}
            />
        ),
        children: (
            <TimelineItemChip
                label={meeting.topic}
                time={formatClock(start, context.offsetSeconds)}
                leading={meeting.pinned ? <TimelineItemMark variant="pinned" /> : <Swatch color={roomColor(category)} />}
            />
        ),
    };
}

/** The input sizes, as the old page's info line, plus how many meetings are placed and with what issues. */
function Summary({ context }: { context: ScheduleContext }) {
    const { schedule, issues } = context;
    if (!schedule) return null;
    const assigned = schedule.meetings.filter(isAssigned).length;
    const all = [...issues.values()];
    const hard = all.filter(hasHardIssue).length;
    const medium = all.filter((issue) => !hasHardIssue(issue) && issue.preferredConflict).length;
    return (
        <div className="flex flex-wrap items-center gap-3">
            <Readout>{schedule.meetings.length} meetings</Readout>
            <Readout>{schedule.people.length} people</Readout>
            <Readout>{schedule.rooms.length} rooms</Readout>
            <Readout>
                {schedule.timeConfiguration.days.length} office days of {schedule.timeConfiguration.granularityInMinutes} minute
                slots
            </Readout>
            {assigned > 0 && (
                <Readout>
                    {assigned} of {schedule.meetings.length} meetings scheduled
                </Readout>
            )}
            {hard > 0 && <Badge state="negative">{hard} with a hard conflict</Badge>}
            {medium > 0 && <Badge state="warning">{medium} with an attendance overlap</Badge>}
        </div>
    );
}

/** Which colour stands for which room: Timeline items only take status colours, so the room shows as a swatch. */
function RoomKey({ context }: { context: ScheduleContext }) {
    return (
        <ul className="flex flex-wrap items-center gap-4 text-sm" aria-label="Room colours">
            {(context.schedule?.rooms ?? []).map((room) => (
                <li key={room.id} className="flex items-center gap-2">
                    <Swatch color={roomColor(context.categories.get(room.id))} />
                    {room.name}
                </li>
            ))}
            <li className="flex items-center gap-2">
                <TimelineItemMark variant="pinned" />
                Pinned meeting
            </li>
        </ul>
    );
}

/** One row per person, with every meeting they attend, as the old "By person" tab. */
export function PeoplePage() {
    const context = useSchedule();
    const { schedule } = context;

    const { groups, items, bands } = useMemo(() => {
        const people = schedule?.people ?? [];
        const meetings = (schedule?.meetings ?? []).filter(isAssigned);
        const items = meetings.flatMap((meeting) =>
            attendees(meeting).map(({ personId, required }) =>
                meetingItem(context, meeting, personId, required ? "Required" : "Preferred"),
            ),
        );
        const meetingCount = new Map<string, number>();
        for (const meeting of schedule?.meetings ?? []) {
            for (const { personId } of attendees(meeting)) meetingCount.set(personId, (meetingCount.get(personId) ?? 0) + 1);
        }
        const groups: TimelineGroupProps[] = people.map((person, order) => {
            const count = meetingCount.get(person.id) ?? 0;
            return {
                id: person.id,
                label: person.fullName,
                order,
                children: <TimelineRowHeader label={person.fullName} detail={`${count} ${count === 1 ? "meeting" : "meetings"}`} />,
            };
        });
        const bands = people.flatMap((person) => closedBands(context, person.id));
        return { groups, items, bands };
    }, [schedule, context]);

    return (
        <DataGate phase={schedule === undefined ? "loading" : groups.length === 0 ? "empty" : "ready"}>
            <div className="flex flex-col gap-4">
                <Summary context={context} />
                <RoomKey context={context} />
                <Timeline
                    aria-label="Meetings by person"
                    items={items}
                    groups={groups}
                    bands={bands}
                    legend={PERSON_LEGEND}
                    options={context.options}
                    bounds={context.bounds ?? "data"}
                    defaultVisibleRange={context.window}
                    pageSize={20}
                    searchable
                />
                <UnassignedMeetings context={context} />
            </div>
        </DataGate>
    );
}

/** One row per room, with the meetings held in it, as the old "By room" tab. */
export function RoomsPage() {
    const context = useSchedule();
    const { schedule } = context;

    const { groups, items, bands } = useMemo(() => {
        const rooms = schedule?.rooms ?? [];
        const groups: TimelineGroupProps[] = rooms.map((room, order) => ({
            id: room.id,
            label: room.name,
            order,
            children: (
                <TimelineRowHeader
                    label={room.name}
                    detail={`${room.capacity} seats`}
                    leading={<Swatch color={roomColor(context.categories.get(room.id))} />}
                />
            ),
        }));
        const items = (schedule?.meetings ?? [])
            .filter(isAssigned)
            .map((meeting) => meetingItem(context, meeting, meeting.roomId));
        const bands = rooms.flatMap((room) => closedBands(context, room.id));
        return { groups, items, bands };
    }, [schedule, context]);

    return (
        <DataGate phase={schedule === undefined ? "loading" : groups.length === 0 ? "empty" : "ready"}>
            <div className="flex flex-col gap-4">
                <Summary context={context} />
                <Timeline
                    aria-label="Meetings by room"
                    items={items}
                    groups={groups}
                    bands={bands}
                    legend={ROOM_LEGEND}
                    options={context.options}
                    bounds={context.bounds ?? "data"}
                    defaultVisibleRange={context.window}
                />
                <UnassignedMeetings context={context} />
            </div>
        </DataGate>
    );
}

/** The meetings without a room or a start, or a note that there are none, as the old page's cards. */
function UnassignedMeetings({ context }: { context: ScheduleContext }) {
    const meetings = (context.schedule?.meetings ?? []).filter((meeting) => !isAssigned(meeting));
    if (!context.schedule) return null;
    if (meetings.length === 0) {
        return (
            <Alert variant="success">
                <AlertTitle>All meetings have been assigned!</AlertTitle>
            </Alert>
        );
    }
    const columns: DataTableColumn<Meeting>[] = [
        { key: "topic", header: "Meeting", rowHeader: true, cell: (meeting) => meeting.topic },
        {
            key: "duration",
            header: "Duration",
            numeric: true,
            cell: (meeting) => formatMinutes(meeting.durationInMinutes),
            value: (meeting) => meeting.durationInMinutes,
        },
        {
            key: "required",
            header: "Required",
            numeric: true,
            cell: (meeting) => attendees(meeting).filter((attendee) => attendee.required).length,
        },
        {
            key: "preferred",
            header: "Preferred",
            numeric: true,
            cell: (meeting) => attendees(meeting).filter((attendee) => !attendee.required).length,
        },
    ];
    return (
        <section className="flex flex-col gap-2">
            <h2>Unassigned meetings ({meetings.length})</h2>
            <div className="overflow-x-auto">
                <DataTable columns={columns} rows={meetings} rowKey={(meeting) => meeting.id} size="sm" />
            </div>
        </section>
    );
}
