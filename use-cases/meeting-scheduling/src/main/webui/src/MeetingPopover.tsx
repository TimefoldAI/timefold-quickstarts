import { type VizCategory } from "@timefoldai/viz-core";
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
    type AssignedMeeting,
    attendees,
    formatClock,
    formatDateTime,
    formatMinutes,
    issueLabels,
    type MeetingIssues,
    meetingSpan,
    type Person,
    type Room,
} from "./meetings.ts";

/** A meeting's record, shown in a timeline item's popover: when and where it is held, and who attends. */
export default function MeetingPopover({
    meeting,
    room,
    roomCategory,
    people,
    issues,
    offsetSeconds,
    attendance,
}: {
    meeting: AssignedMeeting;
    room?: Room;
    roomCategory?: VizCategory;
    people: Map<string, Person>;
    issues?: MeetingIssues;
    offsetSeconds: number;
    /** On a person's row: how that person attends. */
    attendance?: "Required" | "Preferred";
}) {
    const span = meetingSpan(meeting);
    const all = attendees(meeting);
    const names = (required: boolean) =>
        all
            .filter((attendee) => attendee.required === required)
            .map((attendee) => people.get(attendee.personId)?.fullName ?? attendee.personId)
            .join(", ");
    const required = names(true);
    const preferred = names(false);
    const problems = issueLabels(issues);
    return (
        <>
            <PopoverHeader subtitle={attendance ? `${attendance} attendee` : undefined}>{meeting.topic}</PopoverHeader>
            <PopoverDataGrid>
                <PopoverDataGridItem label="Start" value={formatDateTime(meeting.startDateTime, offsetSeconds)} />
                <PopoverDataGridItem label="End" value={formatClock(span.end, offsetSeconds)} />
                <PopoverDataGridItem label="Duration" value={formatMinutes(meeting.durationInMinutes)} />
                <PopoverDataGridItem
                    label="Attendees"
                    value={room ? `${all.length} of ${room.capacity} seats` : `${all.length}`}
                />
            </PopoverDataGrid>
            <PopoverFacet label="Room">
                <Badge category={roomCategory}>{room?.name ?? meeting.roomId}</Badge>
            </PopoverFacet>
            <PopoverDivider />
            {required && (
                <PopoverFacet label="Required">
                    <PopoverValue>{required}</PopoverValue>
                </PopoverFacet>
            )}
            {preferred && (
                <PopoverFacet label="Preferred">
                    <PopoverValue>{preferred}</PopoverValue>
                </PopoverFacet>
            )}
            {(problems.length > 0 || meeting.pinned) && (
                <PopoverFacet label="Flags">
                    <span className="flex flex-wrap gap-1">
                        {meeting.pinned && <Badge>Pinned</Badge>}
                        {problems.map((problem) => (
                            <Badge key={problem.label} state={problem.hard ? "negative" : "warning"}>
                                {problem.label}
                            </Badge>
                        ))}
                    </span>
                </PopoverFacet>
            )}
        </>
    );
}
