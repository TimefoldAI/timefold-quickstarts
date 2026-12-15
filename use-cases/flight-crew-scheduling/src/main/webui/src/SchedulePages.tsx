import { indexBy, type VizCategory } from "@timefoldai/viz-core";
import { useDataSet } from "@timefoldai/viz-platform";
import {
    Badge,
    DataGate,
    DataTable,
    type DataTableColumn,
    PopoverDataGrid,
    PopoverDataGridItem,
    PopoverHeader,
    Readout,
    ShowAllButton,
    Swatch,
    Timeline,
    type TimelineBandProps,
    type TimelineGroupProps,
    type TimelineItemProps,
    type TimelineLegendEntry,
    TimelineItemChip,
    TimelineRowHeader,
} from "@timefoldai/viz-react";
import { type ReactNode, useMemo, useState } from "react";
import { TbGlassCocktail, TbPlaneDeparture } from "react-icons/tb";

import {
    airportCategories,
    daySpan,
    type Employee,
    type Flight,
    type FlightAssignment,
    type OpenFlight,
    openFlights,
    flightWindow,
    formatUtc,
    isPilot,
    route,
    type Schedule,
    type ScheduleInput,
    type ScheduleOutput,
    unassignedSeats,
} from "./schedule.ts";

/** The timeline shows UTC, as the flight times are given in UTC. */
const TIMELINE_OPTIONS = {
    timeZoneOffsetSeconds: 0,
    zoom: { min: 8 * 60 * 60 * 1000, max: 14 * 24 * 60 * 60 * 1000 },
};

const CREW_LEGEND: TimelineLegendEntry[] = [
    { id: "flight", label: "Flight", swatch: "solid", variant: "default" },
    { id: "unavailable", label: "Unavailable day", swatch: "shade", state: "neutral" },
];

const FLIGHT_LEGEND: TimelineLegendEntry[] = [
    { id: "seat", label: "Crewed seat", swatch: "solid", variant: "default" },
    { id: "unassigned", label: "Seat without crew", swatch: "solid", state: "negative" },
];

const tint = (category: VizCategory | undefined) => `var(--viz-cat-${category ?? 1})`;

function CrewIcon({ employee }: { employee: Employee }) {
    return isPilot(employee)
        ? <TbPlaneDeparture aria-label="Pilot" />
        : <TbGlassCocktail aria-label="Flight attendant" />;
}

/** Everything both pages look up: flights and crew by id, airport colours, the seats still open. */
function useScheduleIndex() {
    const { mergedData: schedule } = useDataSet<ScheduleInput, ScheduleOutput, Schedule>();
    return useMemo(() => ({
        schedule,
        flights: indexBy(schedule?.flights ?? [], (flight) => flight.flightNumber),
        employees: indexBy(schedule?.employees ?? [], (employee) => employee.id),
        airports: airportCategories(schedule?.airports ?? []),
        unassigned: schedule ? unassignedSeats(schedule) : [],
        window: flightWindow(schedule?.flights ?? []),
    }), [schedule]);
}

type ScheduleIndex = ReturnType<typeof useScheduleIndex>;

/** A seat's flight and, once solved, its crew member. */
function SeatPopover({ seat, flight, employee, index }: {
    seat: FlightAssignment;
    flight: Flight;
    employee?: Employee;
    index: ScheduleIndex;
}) {
    return (
        <>
            <PopoverHeader category={index.airports.get(flight.departureAirportCode) ?? 1} subtitle={route(flight)}>
                Flight {flight.flightNumber}
            </PopoverHeader>
            <PopoverDataGrid>
                <PopoverDataGridItem label="Departs" value={formatUtc(flight.departureUTCDateTime)} />
                <PopoverDataGridItem label="Arrives" value={formatUtc(flight.arrivalUTCDateTime)} />
                <PopoverDataGridItem label="Seat" value={`${seat.indexInFlight} · ${seat.requiredSkill}`} />
                <PopoverDataGridItem
                    label="Crew"
                    value={employee ? `${employee.name} (${employee.homeAirportCode})` : "Unassigned"}
                />
            </PopoverDataGrid>
        </>
    );
}

/** The counts the old page showed in its header, plus how many seats are still open. */
function Summary({ index }: { index: ScheduleIndex }) {
    const { schedule, unassigned } = index;
    return (
        <div className="flex flex-wrap items-center gap-3">
            <Readout>{schedule?.employees.length} crew members</Readout>
            <Readout>{schedule?.flightAssignments.length} seats</Readout>
            <Readout>{schedule?.flights.length} flights</Readout>
            <Readout>{schedule?.airports.length} airports</Readout>
            {unassigned.length > 0
                ? <Badge state="warning">{`${unassigned.length} seats without crew`}</Badge>
                : <Badge state="positive">All seats assigned</Badge>}
        </div>
    );
}

const SHOWN_FLIGHTS = 10;

/** The flights with seats no crew member flies (all of them before a solve), one row per flight. */
function UnassignedSeats({ index }: { index: ScheduleIndex }) {
    const { schedule, unassigned, airports } = index;
    const [expanded, setExpanded] = useState(false);
    const rows = useMemo(() => (schedule ? openFlights(schedule) : []), [schedule]);
    const columns: DataTableColumn<OpenFlight>[] = [
        { key: "flight", header: "Flight", rowHeader: true, cell: (row) => row.flight.flightNumber },
        {
            key: "route",
            header: "Route",
            cell: (row) => (
                <span className="inline-flex items-center gap-2">
                    <Swatch color={tint(airports.get(row.flight.departureAirportCode))} />
                    {route(row.flight)}
                </span>
            ),
        },
        { key: "departure", header: "Departure", cell: (row) => formatUtc(row.flight.departureUTCDateTime) },
        { key: "arrival", header: "Arrival", cell: (row) => formatUtc(row.flight.arrivalUTCDateTime) },
        {
            key: "missing",
            header: "Seats without crew",
            cell: (row) => (
                <span className="inline-flex flex-wrap gap-1">
                    {row.missing.map(([skill, count]) => <Badge key={skill}>{`${count} × ${skill}`}</Badge>)}
                </span>
            ),
        },
    ];

    return (
        <section className="flex flex-col gap-2">
            <h2>Unassigned seats ({unassigned.length})</h2>
            {rows.length === 0
                ? <p className="text-viz-muted">All seats have been assigned.</p>
                : (
                    <>
                        <div className="overflow-x-auto">
                            <DataTable
                                columns={columns}
                                rows={expanded ? rows : rows.slice(0, SHOWN_FLIGHTS)}
                                rowKey={(row) => row.flight.flightNumber}
                                size="sm"
                            />
                        </div>
                        {rows.length > SHOWN_FLIGHTS && (
                            <div>
                                <ShowAllButton expanded={expanded} onExpandedChange={setExpanded} />
                            </div>
                        )}
                    </>
                )}
        </section>
    );
}

function SchedulePage({ index, children }: { index: ScheduleIndex; children: ReactNode }) {
    const { schedule } = index;
    return (
        <DataGate phase={schedule === undefined ? "loading" : schedule.flights.length === 0 ? "empty" : "ready"}>
            <div className="flex flex-col gap-4">
                <Summary index={index} />
                {children}
                <UnassignedSeats index={index} />
            </div>
        </DataGate>
    );
}

/**
 * One row per crew member, alphabetically: the flights they fly, and the days
 * they cannot fly shaded behind them. A row's pilot or attendant icon is its home airport's
 * colour, the same colour as the flights that depart from it.
 */
export function CrewPage() {
    const index = useScheduleIndex();
    const { schedule, flights, airports } = index;

    const { items, groups, bands } = useMemo(() => {
        const employees = [...(schedule?.employees ?? [])].sort((a, b) => a.name.localeCompare(b.name));
        const groups: TimelineGroupProps[] = employees.map((employee, order) => ({
            id: employee.id,
            // The search box filters on this, so crew can be found by name or home airport.
            label: `${employee.name} (${employee.homeAirportCode})`,
            order,
            children: (
                <TimelineRowHeader
                    label={employee.name}
                    detail={employee.homeAirportCode}
                    leading={
                        <span style={{ color: tint(airports.get(employee.homeAirportCode)) }}>
                            <CrewIcon employee={employee} />
                        </span>
                    }
                />
            ),
        }));

        const bands: TimelineBandProps[] = employees.flatMap((employee) =>
            (employee.unavailableDays ?? []).map((day) => ({
                id: `${employee.id}-unavailable-${day}`,
                group: employee.id,
                ...daySpan(day),
                state: "neutral" as const,
                fill: "shade" as const,
            })),
        );

        const items: TimelineItemProps[] = (schedule?.flightAssignments ?? []).flatMap((seat) => {
            const flight = flights.get(seat.flightNumber);
            const employee = index.employees.get(seat.employeeId ?? "");
            if (!flight || !employee) return [];
            return [{
                id: seat.id,
                group: employee.id,
                start: flight.departureUTCDateTime,
                end: flight.arrivalUTCDateTime,
                label: `${flight.flightNumber} ${route(flight)}`,
                popover: <SeatPopover seat={seat} flight={flight} employee={employee} index={index} />,
                children: (
                    <TimelineItemChip
                        label={`${flight.flightNumber} ${route(flight)}`}
                        leading={<Swatch color={tint(airports.get(flight.departureAirportCode))} />}
                    />
                ),
            }];
        });

        return { items, groups, bands };
    }, [schedule, flights, airports, index]);

    return (
        <SchedulePage index={index}>
            <Timeline
                aria-label="Flights by crew member"
                items={items}
                groups={groups}
                bands={bands}
                legend={CREW_LEGEND}
                options={TIMELINE_OPTIONS}
                defaultVisibleRange={index.window}
                pageSize={15}
                searchable
            />
        </SchedulePage>
    );
}

/**
 * One row per flight, in departure order: a bar per seat, with its crew
 * member, or in red while nobody flies it.
 */
export function FlightsPage() {
    const index = useScheduleIndex();
    const { schedule, airports, employees } = index;

    const { items, groups } = useMemo(() => {
        const flights = [...(schedule?.flights ?? [])].sort((a, b) =>
            Date.parse(a.departureUTCDateTime) - Date.parse(b.departureUTCDateTime)
            || a.flightNumber.localeCompare(b.flightNumber));
        const groups: TimelineGroupProps[] = flights.map((flight, order) => ({
            id: flight.flightNumber,
            // The search box filters on this, so flights can be found by number or airport.
            label: `${flight.flightNumber}: ${route(flight)}`,
            order,
            children: (
                <TimelineRowHeader
                    label={flight.flightNumber}
                    detail={route(flight)}
                    leading={<Swatch color={tint(airports.get(flight.departureAirportCode))} />}
                />
            ),
        }));

        const items: TimelineItemProps[] = (schedule?.flightAssignments ?? []).flatMap((seat) => {
            const flight = index.flights.get(seat.flightNumber);
            if (!flight) return [];
            const employee = employees.get(seat.employeeId ?? "");
            const popover = <SeatPopover seat={seat} flight={flight} employee={employee} index={index} />;
            const common = {
                id: seat.id,
                group: flight.flightNumber,
                start: flight.departureUTCDateTime,
                end: flight.arrivalUTCDateTime,
                popover,
            };
            return [employee
                ? {
                    ...common,
                    label: employee.name,
                    children: <TimelineItemChip label={employee.name} leading={<CrewIcon employee={employee} />} />,
                }
                : {
                    ...common,
                    state: "negative" as const,
                    label: `No ${seat.requiredSkill.toLowerCase()}`,
                    statusLabel: "has no crew member",
                    children: <TimelineItemChip label={`No ${seat.requiredSkill.toLowerCase()}`} />,
                }];
        });

        return { items, groups };
    }, [schedule, airports, employees, index]);

    return (
        <SchedulePage index={index}>
            <Timeline
                aria-label="Crew by flight"
                items={items}
                groups={groups}
                legend={FLIGHT_LEGEND}
                options={TIMELINE_OPTIONS}
                defaultVisibleRange={index.window}
                pageSize={15}
                searchable
            />
        </SchedulePage>
    );
}
