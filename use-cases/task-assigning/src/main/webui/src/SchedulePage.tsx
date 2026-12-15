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
    PopoverDivider,
    PopoverFacet,
    PopoverHeader,
    PopoverNote,
    Readout,
    ShowAllButton,
    Swatch,
    Timeline,
    type TimelineGroupProps,
    type TimelineItemProps,
    type TimelineLegendEntry,
    TimelineItemChip,
    TimelineRowHeader,
} from "@timefoldai/viz-react";
import { useMemo, useState } from "react";

import {
    AFFINITY_DURATION_MULTIPLIER,
    AFFINITY_LABELS,
    type Affinity,
    categoryColor,
    type Customer,
    customerCategories,
    type Employee,
    formatClock,
    formatDuration,
    HOUR_MILLIS,
    indexSchedule,
    makespan,
    PRIORITY_LABELS,
    type Priority,
    type ScheduledTask,
    sortUnassigned,
    type Task,
    type TaskAssigningInput,
    type TaskAssigningOutput,
    taskName,
    type TaskSchedule,
    type TaskType,
    toEpochMillis,
} from "./tasks.ts";

const LEGEND: TimelineLegendEntry[] = [
    { id: "task", label: "Task", swatch: "card", variant: "default" },
    { id: "no-affinity", label: "No customer affinity (takes 4× as long)", swatch: "card", state: "warning" },
    { id: "missing-skill", label: "Missing a required skill", swatch: "card", state: "negative" },
];

/** Priorities as badges: critical red, major orange, minor plain (the old page's red and green chevrons). */
const PRIORITY_STATES: Record<Priority, "negative" | "warning" | undefined> = {
    CRITICAL: "negative",
    MAJOR: "warning",
    MINOR: undefined,
};

/**
 * One row per employee, alphabetically, with the tasks they work on in order;
 * the tasks nobody works on are listed below the chart.
 */
export default function SchedulePage() {
    const { mergedData: schedule } = useDataSet<TaskAssigningInput, TaskAssigningOutput, TaskSchedule>();

    const { index, colors, items, groups, window, zoom, end } = useMemo(() => {
        const index = indexSchedule(schedule);
        const colors = customerCategories(schedule?.customers ?? []);
        const employees = (schedule?.employees ?? []).toSorted((a, b) => a.fullName.localeCompare(b.fullName));

        const groups: TimelineGroupProps[] = employees.map((employee, order) =>
            employeeGroup(employee, order, index.scheduled.filter((entry) => entry.employee.id === employee.id), index.customers, colors));
        const items: TimelineItemProps[] = index.scheduled.map((entry) => taskItem(entry, colors));

        // The whole schedule in view (with a little room after the last task), at least the old page's four hours.
        const end = makespan(index.scheduled);
        const window = { start: toEpochMillis(0), end: toEpochMillis(Math.max(Math.ceil((end ?? 0) * 1.05), 240)) };
        // One hour, as the old page's zoomMin, up to the whole schedule.
        const zoom = { min: HOUR_MILLIS, max: Math.max(24 * HOUR_MILLIS, window.end - window.start) };
        return { index, colors, items, groups, window, zoom, end };
    }, [schedule]);

    const missingSkillTasks = index.scheduled.filter((entry) => entry.missingSkills.length > 0).length;

    return (
        <DataGate phase={schedule === undefined ? "loading" : groups.length === 0 ? "empty" : "ready"}>
            <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center gap-3">
                    <Readout>{schedule?.tasks.length} tasks</Readout>
                    <Readout>{schedule?.employees.length} employees</Readout>
                    <Readout>{schedule?.customers.length} customers</Readout>
                    <Readout>{schedule?.taskTypes.length} task types</Readout>
                    {end !== undefined && <Readout>{`Last task ends ${formatClock(end)}`}</Readout>}
                    {index.unassigned.length > 0 && <Badge state="warning">{index.unassigned.length} unassigned</Badge>}
                    {missingSkillTasks > 0 && <Badge state="negative">{missingSkillTasks} missing a skill</Badge>}
                </div>
                <CustomerLegend customers={schedule?.customers ?? []} colors={colors} />
                <Timeline
                    // The first solution brings the first tasks: open once more on the whole schedule then.
                    key={end === undefined ? "unsolved" : "solved"}
                    aria-label="Tasks by employee"
                    items={items}
                    groups={groups}
                    legend={LEGEND}
                    options={{ autoScaleAxis: true, timeZoneOffsetSeconds: 0, zoom }}
                    defaultVisibleRange={window}
                    pageSize={15}
                    searchable
                />
                <UnassignedTasks tasks={index.unassigned} taskTypes={index.taskTypes} customers={index.customers} colors={colors} />
            </div>
        </DataGate>
    );
}

function CustomerLegend({ customers, colors }: { customers: Customer[]; colors: Map<string, VizCategory> }) {
    return (
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm" aria-label="Customers">
            {customers.map((customer) => (
                <li key={customer.id} className="flex items-center gap-2">
                    <Swatch color={categoryColor(colors.get(customer.id))} />
                    {customer.name}
                </li>
            ))}
        </ul>
    );
}

/**
 * A task on its employee's row, from its solved start for as long as the employee's
 * affinity with its customer makes it take. The swatch is its customer's colour;
 * the tint flags a missing skill (red) or no affinity with the customer (orange).
 */
function taskItem(entry: ScheduledTask, colors: Map<string, VizCategory>): TimelineItemProps {
    const name = taskName(entry.task, entry.taskType);
    const statuses = [
        entry.missingSkills.length > 0 ? `missing ${entry.missingSkills.join(", ")}` : undefined,
        entry.affinity === "NONE" ? "no customer affinity" : undefined,
    ].filter(Boolean);
    return {
        id: entry.task.id,
        group: entry.employee.id,
        start: toEpochMillis(entry.start),
        end: toEpochMillis(entry.end),
        ...(entry.missingSkills.length > 0
            ? { state: "negative" as const }
            : entry.affinity === "NONE"
                ? { state: "warning" as const }
                : { variant: "default" as const }),
        statusLabel: statuses.length > 0 ? statuses.join(", ") : undefined,
        label: `${name}, ${entry.customer?.name ?? entry.task.customerId}, ${PRIORITY_LABELS[entry.task.priority]} priority`,
        popover: <ScheduledTaskPopover entry={entry} />,
        children: (
            <TimelineItemChip
                label={name}
                time={PRIORITY_LABELS[entry.task.priority]}
                leading={<Swatch color={categoryColor(colors.get(entry.task.customerId))} />}
            />
        ),
    };
}

function PriorityBadge({ priority }: { priority: Priority }) {
    return <Badge state={PRIORITY_STATES[priority]}>{PRIORITY_LABELS[priority]}</Badge>;
}

function CustomerBadge({ customerId, customers, colors }: { customerId: string; customers: Map<string, Customer>; colors: Map<string, VizCategory> }) {
    return <Badge category={colors.get(customerId)}>{customers.get(customerId)?.name ?? customerId}</Badge>;
}

/** The required skills: green-bordered when the employee has them, solid red when they lack them, plain while unassigned. */
function RequiredSkills({ taskType, missing }: { taskType: TaskType; missing?: string[] }) {
    return (
        <span className="flex flex-wrap gap-1">
            {(taskType.requiredSkills ?? []).toSorted().map((skill) => {
                if (missing === undefined) return <Badge key={skill}>{skill}</Badge>;
                return missing.includes(skill)
                    ? <Badge key={skill} state="negative">{`${skill} missing`}</Badge>
                    : <Badge key={skill} state="positive" border>{skill}</Badge>;
            })}
        </span>
    );
}

function ScheduledTaskPopover({ entry }: { entry: ScheduledTask }) {
    const { task, taskType, employee, affinity } = entry;
    return (
        <>
            <PopoverHeader subtitle={`${formatClock(entry.start)} - ${formatClock(entry.end)}`}>
                {taskName(task, taskType)}
            </PopoverHeader>
            <PopoverDataGrid>
                <PopoverDataGridItem label="Employee" value={employee.fullName} />
                <PopoverDataGridItem label="Customer" value={entry.customer?.name ?? task.customerId} />
                <PopoverDataGridItem label="Priority" value={PRIORITY_LABELS[task.priority]} />
                <PopoverDataGridItem label="Affinity" value={AFFINITY_LABELS[affinity]} />
                <PopoverDataGridItem label="Duration" value={formatDuration(entry.duration)} />
                <PopoverDataGridItem label="Earliest start" value={formatClock(task.minStartTimeInMinutes)} />
            </PopoverDataGrid>
            <PopoverDivider />
            <PopoverFacet label="Requires">
                <RequiredSkills taskType={taskType} missing={entry.missingSkills} />
            </PopoverFacet>
            {affinity !== "HIGH" && (
                <PopoverNote>
                    {`${AFFINITY_LABELS[affinity]} with this customer: ${AFFINITY_DURATION_MULTIPLIER[affinity]}× the base ${formatDuration(taskType.baseDurationInMinutes)}.`}
                </PopoverNote>
            )}
            {entry.missingSkills.length > 0 && (
                <PopoverNote>{`${employee.fullName} lacks ${entry.missingSkills.join(", ")}.`}</PopoverNote>
            )}
        </>
    );
}

/** An employee's row: their name, how many tasks they have and when they finish, and their skills. */
function employeeGroup(
    employee: Employee,
    order: number,
    tasks: ScheduledTask[],
    customers: Map<string, Customer>,
    colors: Map<string, VizCategory>,
): TimelineGroupProps {
    const end = makespan(tasks);
    const detail = `${tasks.length} ${tasks.length === 1 ? "task" : "tasks"}${end === undefined ? "" : `, until ${formatClock(end)}`}`;
    const skills = (employee.skills ?? []).toSorted();
    return {
        id: employee.id,
        label: employee.fullName,
        order,
        popover: <EmployeePopover employee={employee} detail={detail} customers={customers} colors={colors} />,
        children: (
            <TimelineRowHeader label={employee.fullName} detail={detail}>
                {skills.map((skill) => <Badge key={skill}>{skill}</Badge>)}
            </TimelineRowHeader>
        ),
    };
}

const AFFINITY_ORDER: Affinity[] = ["HIGH", "MEDIUM", "LOW", "NONE"];

function EmployeePopover({ employee, detail, customers, colors }: {
    employee: Employee;
    detail: string;
    customers: Map<string, Customer>;
    colors: Map<string, VizCategory>;
}) {
    return (
        <>
            <PopoverHeader subtitle={detail}>{employee.fullName}</PopoverHeader>
            <PopoverFacet label="Skills">
                <span className="flex flex-wrap gap-1">
                    {(employee.skills ?? []).toSorted().map((skill) => <Badge key={skill}>{skill}</Badge>)}
                </span>
            </PopoverFacet>
            {AFFINITY_ORDER.map((affinity) => {
                const ids = [...customers.keys()].filter((id) => (employee.customerAffinities?.[id] ?? "NONE") === affinity);
                return ids.length > 0 && (
                    <PopoverFacet key={affinity} label={AFFINITY_LABELS[affinity]}>
                        <span className="flex flex-wrap gap-1">
                            {ids.map((id) => <CustomerBadge key={id} customerId={id} customers={customers} colors={colors} />)}
                        </span>
                    </PopoverFacet>
                );
            })}
        </>
    );
}

const SHOWN_TASKS = 10;

function UnassignedTasks({ tasks, taskTypes, customers, colors }: {
    tasks: Task[];
    taskTypes: Map<string, TaskType>;
    customers: Map<string, Customer>;
    colors: Map<string, VizCategory>;
}) {
    const [expanded, setExpanded] = useState(false);
    const rows = useMemo(() => sortUnassigned(tasks, taskTypes), [tasks, taskTypes]);

    if (rows.length === 0) {
        return (
            <Alert variant="success">
                <AlertTitle>All tasks have been assigned!</AlertTitle>
            </Alert>
        );
    }

    const columns: DataTableColumn<Task>[] = [
        { key: "task", header: "Task", rowHeader: true, cell: (task) => taskName(task, taskTypes.get(task.taskTypeCode)) },
        {
            key: "customer",
            header: "Customer",
            cell: (task) => <CustomerBadge customerId={task.customerId} customers={customers} colors={colors} />,
            value: (task) => customers.get(task.customerId)?.name ?? task.customerId,
        },
        {
            key: "priority",
            header: "Priority",
            cell: (task) => <PriorityBadge priority={task.priority} />,
            value: (task) => PRIORITY_LABELS[task.priority],
        },
        {
            key: "skills",
            header: "Required skills",
            cell: (task) => {
                const taskType = taskTypes.get(task.taskTypeCode);
                return taskType ? <RequiredSkills taskType={taskType} /> : null;
            },
            value: (task) => (taskTypes.get(task.taskTypeCode)?.requiredSkills ?? []).join(", "),
        },
        {
            key: "duration",
            header: "Base duration",
            numeric: true,
            cell: (task) => formatDuration(taskTypes.get(task.taskTypeCode)?.baseDurationInMinutes ?? 0),
            value: (task) => taskTypes.get(task.taskTypeCode)?.baseDurationInMinutes ?? 0,
        },
        {
            key: "earliest",
            header: "Earliest start",
            cell: (task) => formatClock(task.minStartTimeInMinutes),
            value: (task) => task.minStartTimeInMinutes,
        },
    ];

    return (
        <section className="flex flex-col gap-2">
            <h2>Unassigned tasks ({rows.length})</h2>
            <div className="overflow-x-auto">
                <DataTable
                    columns={columns}
                    rows={expanded ? rows : rows.slice(0, SHOWN_TASKS)}
                    rowKey={(task) => task.id}
                    size="sm"
                />
            </div>
            {rows.length > SHOWN_TASKS && (
                <div>
                    <ShowAllButton expanded={expanded} onExpandedChange={setExpanded} />
                </div>
            )}
        </section>
    );
}
