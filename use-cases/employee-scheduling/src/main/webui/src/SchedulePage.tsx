import { useDataSet } from "@timefoldai/viz-platform";
import {
    Badge,
    DataGate,
    PopoverDataGrid,
    PopoverDataGridItem,
    PopoverDivider,
    PopoverFacet,
    PopoverHeader,
    PopoverNote,
    PopoverValue,
    Readout,
    Timeline,
    type TimelineBandProps,
    type TimelineGroupProps,
    type TimelineItemProps,
    type TimelineLegendEntry,
    TimelineItemChip,
    TimelineRowHeader,
} from "@timefoldai/viz-react";
import { useMemo } from "react";

import {
    availability,
    AVAILABILITY_LABELS,
    AVAILABILITY_TINTS,
    type Availability,
    type Employee,
    firstWeek,
    formatDate,
    formatDateTime,
    formatShiftTime,
    hasSkill,
    isAssigned,
    locations,
    type Schedule,
    type ScheduleInput,
    type ScheduleOutput,
    scheduleOffsetSeconds,
    type Shift,
    startOfDay,
} from "./schedule.ts";

const DAY_MILLIS = 86_400_000;

/** Two days to four weeks, as the old page allowed. */
const ZOOM = { min: 2 * DAY_MILLIS, max: 28 * DAY_MILLIS };

const SHIFT_LEGEND: TimelineLegendEntry[] = [
    { id: "neutral", label: "Shift", swatch: "card", ...AVAILABILITY_TINTS.neutral },
    { id: "desired", label: "On a desired day", swatch: "card", ...AVAILABILITY_TINTS.desired },
    { id: "undesired", label: "On an undesired day", swatch: "card", ...AVAILABILITY_TINTS.undesired },
    { id: "unavailable", label: "On an unavailable day", swatch: "card", ...AVAILABILITY_TINTS.unavailable },
];

const EMPLOYEE_LEGEND: TimelineLegendEntry[] = [
    ...SHIFT_LEGEND,
    { id: "desired-day", label: "Desired day", swatch: "tint", ...AVAILABILITY_TINTS.desired },
    { id: "undesired-day", label: "Undesired day", swatch: "tint", ...AVAILABILITY_TINTS.undesired },
    { id: "unavailable-day", label: "Unavailable day", swatch: "tint", ...AVAILABILITY_TINTS.unavailable },
];

const LOCATION_LEGEND: TimelineLegendEntry[] = [
    ...SHIFT_LEGEND,
    { id: "unassigned", label: "Unassigned", swatch: "card", state: "neutral" },
];

export type ScheduleView = "employees" | "locations";

export const VIEWS: { value: ScheduleView; label: string }[] = [
    { value: "employees", label: "By employee" },
    { value: "locations", label: "By location" },
];

export default function SchedulePage({ view }: { view: ScheduleView }) {
    const { mergedData: schedule } = useDataSet<ScheduleInput, ScheduleOutput, Schedule>();

    const { items, groups, bands, unassigned, offsetSeconds, window } = useMemo(() => {
        const employeeByName = new Map((schedule?.employees ?? []).map((employee) => [employee.name, employee]));
        const shifts = schedule?.shifts ?? [];
        const offsetSeconds = scheduleOffsetSeconds(schedule);
        const employeeOf = (shift: Shift) => (shift.employeeName == null ? undefined : employeeByName.get(shift.employeeName));
        const byEmployee = view === "employees";

        const items: TimelineItemProps[] = shifts.flatMap((shift) => {
            const employee = employeeOf(shift);
            if (byEmployee && !employee) {
                // An unassigned shift has no employee row; the location view shows it.
                return [];
            }
            return [shiftItem(shift, employee, byEmployee ? employee!.name : shift.location, byEmployee)];
        });

        const groups: TimelineGroupProps[] = byEmployee
            ? (schedule?.employees ?? []).map((employee, order) => employeeGroup(employee, order, shifts))
            : locations(schedule).map((location, order) => locationGroup(location, order, shifts));

        const bands: TimelineBandProps[] = byEmployee && offsetSeconds !== undefined
            ? (schedule?.employees ?? []).flatMap((employee) => employeeBands(employee, offsetSeconds))
            : [];

        return {
            items,
            groups,
            bands,
            unassigned: shifts.filter((shift) => !isAssigned(shift)).length,
            offsetSeconds,
            window: firstWeek(schedule),
        };
    }, [schedule, view]);

    return (
        <DataGate phase={schedule === undefined ? "loading" : groups.length === 0 ? "empty" : "ready"}>
            <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center gap-3">
                    <Readout>{schedule?.shifts.length} shifts</Readout>
                    <Readout>{schedule?.employees.length} employees</Readout>
                    <Readout>{locations(schedule).length} locations</Readout>
                    {unassigned > 0 && <Badge state="warning">{unassigned} unassigned</Badge>}
                </div>
                <Timeline
                    aria-label={view === "employees" ? "Shifts by employee" : "Shifts by location"}
                    items={items}
                    groups={groups}
                    bands={bands}
                    legend={view === "employees" ? EMPLOYEE_LEGEND : LOCATION_LEGEND}
                    options={{ zoom: ZOOM, timeZoneOffsetSeconds: offsetSeconds }}
                    defaultVisibleRange={window}
                    pageSize={15}
                    searchable
                />
            </div>
        </DataGate>
    );
}

/**
 * A shift on a row: tinted by how its employee feels about its day, and
 * labelled with what the row does not already say (the location on an
 * employee's row, the employee on a location's row).
 */
function shiftItem(shift: Shift, employee: Employee | undefined, group: string, byEmployee: boolean): TimelineItemProps {
    const time = formatShiftTime(shift);
    if (!employee) {
        return {
            id: shift.id,
            group,
            start: shift.start,
            end: shift.end,
            state: "neutral",
            statusLabel: "unassigned",
            label: `Unassigned ${shift.requiredSkill}`,
            popover: <ShiftPopover shift={shift} />,
            children: <ShiftContent label="Unassigned" time={time} skill={shift.requiredSkill} />,
        };
    }
    const fit = availability(shift, employee);
    const skilled = hasSkill(employee, shift.requiredSkill);
    const statuses = [
        fit === "neutral" ? undefined : `on an ${fit} day`.replace("an desired", "a desired"),
        skilled ? undefined : `missing skill ${shift.requiredSkill}`,
    ].filter(Boolean);
    return {
        id: shift.id,
        group,
        start: shift.start,
        end: shift.end,
        ...AVAILABILITY_TINTS[fit],
        statusLabel: statuses.length > 0 ? statuses.join(", ") : undefined,
        label: byEmployee ? shift.location : employee.name,
        popover: <ShiftPopover shift={shift} employee={employee} fit={fit} />,
        children: (
            <ShiftContent
                label={byEmployee ? shift.location : employee.name}
                time={time}
                skill={shift.requiredSkill}
                skilled={skilled}
            />
        ),
    };
}

/** The shift's label, hours and required skill; the skill turns red when the employee lacks it. */
function ShiftContent({ label, time, skill, skilled }: { label: string; time: string; skill: string; skilled?: boolean }) {
    return (
        <div className="flex min-w-0 flex-col gap-0.5 py-0.5">
            <TimelineItemChip label={label} time={time} />
            <div className="flex min-w-0 px-1">
                <SkillBadge skill={skill} skilled={skilled} />
            </div>
        </div>
    );
}

/**
 * A required skill: green-bordered when the assigned employee has it, solid red
 * when they lack it, and plain when nobody is assigned yet (or it is one of the
 * employee's own skills).
 */
function SkillBadge({ skill, skilled }: { skill: string; skilled?: boolean }) {
    if (skilled === undefined) {
        return <Badge>{skill}</Badge>;
    }
    return skilled
        ? <Badge state="positive" border>{skill}</Badge>
        : <Badge state="negative">{`${skill} missing`}</Badge>;
}

function ShiftPopover({ shift, employee, fit }: { shift: Shift; employee?: Employee; fit?: Availability }) {
    return (
        <>
            <PopoverHeader subtitle={formatShiftTime(shift)}>{shift.location}</PopoverHeader>
            <PopoverDataGrid>
                <PopoverDataGridItem label="Starts" value={formatDateTime(shift.start)} />
                <PopoverDataGridItem label="Ends" value={formatDateTime(shift.end)} />
                <PopoverDataGridItem label="Employee" value={employee?.name ?? "Unassigned"} />
            </PopoverDataGrid>
            <PopoverDivider />
            <PopoverFacet label="Requires">
                <SkillBadge skill={shift.requiredSkill} skilled={employee && hasSkill(employee, shift.requiredSkill)} />
            </PopoverFacet>
            {employee && fit && fit !== "neutral" && (
                <PopoverNote>{`${employee.name} marked this day as ${AVAILABILITY_LABELS[fit].toLowerCase()}.`}</PopoverNote>
            )}
        </>
    );
}

/** An employee's row: their name, how many shifts they work, and their skills. */
function employeeGroup(employee: Employee, order: number, shifts: Shift[]): TimelineGroupProps {
    const count = shifts.filter((shift) => shift.employeeName === employee.name).length;
    return {
        id: employee.name,
        label: employee.name,
        order,
        popover: <EmployeePopover employee={employee} shifts={count} />,
        children: (
            <TimelineRowHeader label={employee.name} detail={`${count} shifts`}>
                {employee.skills.map((skill) => <Badge key={skill}>{skill}</Badge>)}
            </TimelineRowHeader>
        ),
    };
}

function EmployeePopover({ employee, shifts }: { employee: Employee; shifts: number }) {
    const days = (dates: string[] | undefined) => (dates ?? []).map(formatDate).join(", ");
    return (
        <>
            <PopoverHeader subtitle={`${shifts} shifts`}>{employee.name}</PopoverHeader>
            <PopoverFacet label="Skills">
                {employee.skills.map((skill) => <Badge key={skill}>{skill}</Badge>)}
            </PopoverFacet>
            {(["unavailable", "undesired", "desired"] as const).map((fit) => {
                const dates = days(employee[`${fit}Dates`]);
                return dates && (
                    <PopoverFacet key={fit} label={AVAILABILITY_LABELS[fit]}>
                        <PopoverValue>{dates}</PopoverValue>
                    </PopoverFacet>
                );
            })}
        </>
    );
}

/** A location's row: its name and how many of its shifts have an employee. */
function locationGroup(location: string, order: number, shifts: Shift[]): TimelineGroupProps {
    const atLocation = shifts.filter((shift) => shift.location === location);
    const assigned = atLocation.filter(isAssigned).length;
    return {
        id: location,
        label: location,
        order,
        children: (
            <TimelineRowHeader
                label={location}
                detail={`${atLocation.length} shifts`}
                metric={`${assigned}/${atLocation.length}`}
                load={atLocation.length === 0 ? undefined : [
                    { id: "assigned", share: assigned / atLocation.length },
                ]}
            />
        ),
    };
}

/**
 * The employee's unavailable, undesired and desired days behind their shifts:
 * a full-height tint, plus a strip whose popover names it, since a band has no
 * text of its own.
 */
function employeeBands(employee: Employee, offsetSeconds: number): TimelineBandProps[] {
    return (["unavailable", "undesired", "desired"] as const).flatMap((fit) =>
        (employee[`${fit}Dates`] ?? []).flatMap((date) => {
            const id = `${employee.name}-${fit}-${date}`;
            const start = startOfDay(date, offsetSeconds);
            const span = { group: employee.name, start, end: start + DAY_MILLIS, ...AVAILABILITY_TINTS[fit] };
            return [
                { id, ...span, fill: "tint" as const },
                {
                    id: `${id}-strip`,
                    ...span,
                    fill: "strip" as const,
                    popover: `${employee.name}: ${AVAILABILITY_LABELS[fit].toLowerCase()} on ${formatDate(date)}`,
                },
            ];
        }));
}
