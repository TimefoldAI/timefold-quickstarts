import { type VizCategory } from "@timefoldai/viz-core";
import { useDataSet } from "@timefoldai/viz-platform";
import { Badge, DataGate, DataTable, type DataTableColumn, Readout, Swatch } from "@timefoldai/viz-react";
import { type ReactNode, useMemo } from "react";

import {
    assignmentCountRange,
    confrontationCounts,
    dayLabel,
    dayTeamCells,
    isAssigned,
    type Match,
    matchNumbers,
    type Team,
    teamCategories,
    type TeamSummary,
    teamSummaries,
    type TournamentSchedule,
    tournamentDays,
    type TournamentScheduleInput,
    type TournamentScheduleOutput,
} from "./tournament.ts";

export const PAGE_DEFINITIONS = [
    { value: "schedule", label: "Schedule" },
    { value: "balance", label: "Balance" },
] as const;

/** Everything both pages derive from the merged schedule. */
function useTournament() {
    const { mergedData: schedule } = useDataSet<TournamentScheduleInput, TournamentScheduleOutput, TournamentSchedule>();
    const derived = useMemo(() => {
        if (!schedule) {
            return undefined;
        }
        const summaries = teamSummaries(schedule);
        return {
            schedule,
            days: tournamentDays(schedule),
            numbers: matchNumbers(schedule.matches),
            categories: teamCategories(schedule.teams),
            cell: dayTeamCells(schedule),
            confrontations: confrontationCounts(schedule),
            summaries,
            unassigned: schedule.matches.filter((match) => !isAssigned(match)),
            range: assignmentCountRange(summaries),
            clashes: summaries.reduce((sum, s) => sum + s.unavailableClashes, 0),
            doubleBooked: summaries.reduce((sum, s) => sum + s.doubleBookedDays, 0),
        };
    }, [schedule]);
    return { schedule, derived };
}

type Tournament = NonNullable<ReturnType<typeof useTournament>["derived"]>;

function Summary({ tournament }: { tournament: Tournament }) {
    const { schedule, days, unassigned, range, clashes, doubleBooked, summaries } = tournament;
    const fewest = summaries.length > 0 ? Math.min(...summaries.map((summary) => summary.matches)) : undefined;
    return (
        <div className="flex flex-wrap items-center gap-3">
            <Readout>{schedule.teams.length} teams</Readout>
            <Readout>{schedule.matches.length} matches</Readout>
            <Readout>{days.length} days</Readout>
            {unassigned.length > 0 ? (
                <Badge state="warning">{unassigned.length} unassigned</Badge>
            ) : (
                <Badge state="positive">All matches assigned</Badge>
            )}
            {clashes > 0 && <Badge state="negative">{clashes} on an unavailable day</Badge>}
            {doubleBooked > 0 && <Badge state="negative">{doubleBooked} double-booked days</Badge>}
            {fewest !== undefined && unassigned.length < schedule.matches.length && (
                <Badge>{range === 0 ? `${fewest} matches per team` : `${fewest}–${fewest + range} matches per team`}</Badge>
            )}
        </div>
    );
}

function teamHeader(team: Team, category: VizCategory | undefined): ReactNode {
    return (
        <span className="flex items-center gap-2 whitespace-nowrap">
            <Swatch color={`var(--viz-cat-${category ?? 1})`} />
            {team.name}
        </span>
    );
}

/** The old page's view: which team plays which match on which day, with each team's unavailable days. */
export function SchedulePage() {
    const { schedule, derived } = useTournament();

    const columns: DataTableColumn<string>[] = derived
        ? [
              {
                  key: "day",
                  header: "Day",
                  rowHeader: true,
                  cell: (day) => <span className="whitespace-nowrap">{dayLabel(day)}</span>,
              },
              ...derived.schedule.teams.map((team) => ({
                  key: team.id,
                  header: teamHeader(team, derived.categories.get(team.id)),
                  cell: (day: string) => {
                      const { matches, unavailable } = derived.cell(day, team.id);
                      return (
                          <div className="flex min-w-24 flex-col gap-1">
                              {unavailable && (
                                  <Badge state={matches.length > 0 ? "negative" : undefined}>Unavailable</Badge>
                              )}
                              {matches.map((match) => (
                                  <MatchCard
                                      key={match.id}
                                      category={derived.categories.get(team.id) ?? 1}
                                      clash={unavailable || matches.length > 1}
                                  >
                                      Match {derived.numbers.get(match.id)}
                                  </MatchCard>
                              ))}
                          </div>
                      );
                  },
              })),
          ]
        : [];

    return (
        <DataGate phase={schedule === undefined ? "loading" : schedule.matches.length === 0 ? "empty" : "ready"}>
            {derived && (
                <div className="flex flex-col gap-4">
                    <Summary tournament={derived} />
                    <div className="overflow-x-auto">
                        <DataTable columns={columns} rows={derived.days} rowKey={(day) => day} />
                    </div>
                    <UnassignedMatches matches={derived.unassigned} numbers={derived.numbers} />
                </div>
            )}
        </DataGate>
    );
}

function UnassignedMatches({ matches, numbers }: { matches: Match[]; numbers: Map<string, number> }) {
    if (matches.length === 0) {
        return null;
    }
    return (
        <section className="flex flex-col gap-2">
            <h2>Unassigned matches</h2>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                {matches.map((match) => (
                    <div key={match.id} className="rounded-md border border-dashed border-viz-muted px-2 py-1 text-sm">
                        <div className="font-medium">Match {numbers.get(match.id)}</div>
                        <div className="text-viz-muted">{dayLabel(match.date)}</div>
                    </div>
                ))}
            </div>
        </section>
    );
}

/** A match, tinted by its team; a clash (unavailable or double-booked) gets a dashed outline. */
function MatchCard({ category, clash, children }: { category: VizCategory; clash: boolean; children: ReactNode }) {
    const tint = `var(--viz-cat-${category})`;
    return (
        <div
            className="rounded-md px-2 py-1 text-sm whitespace-nowrap"
            style={{
                borderLeft: `4px solid ${tint}`,
                background: `color-mix(in oklab, ${tint} 14%, transparent)`,
                outline: clash ? "1px dashed var(--viz-item-negative)" : undefined,
            }}
        >
            {children}
        </div>
    );
}

/** Per team, how many matches it plays, and how often each pair of teams plays on the same day. */
export function BalancePage() {
    const { schedule, derived } = useTournament();

    const summaryColumns: DataTableColumn<TeamSummary>[] = [
        {
            key: "team",
            header: "Team",
            rowHeader: true,
            cell: (summary) => teamHeader(summary.team, derived?.categories.get(summary.team.id)),
        },
        { key: "matches", header: "Matches", numeric: true, cell: (summary) => summary.matches },
        { key: "unavailableDays", header: "Unavailable days", numeric: true, cell: (summary) => summary.unavailableDays },
        {
            key: "conflicts",
            header: "Conflicts",
            numeric: true,
            cell: (summary) => {
                const conflicts = summary.unavailableClashes + summary.doubleBookedDays;
                return conflicts > 0 ? <Badge state="negative">{conflicts}</Badge> : 0;
            },
        },
    ];

    const confrontationColumns: DataTableColumn<Team>[] = derived
        ? [
              {
                  key: "team",
                  header: "Team",
                  rowHeader: true,
                  cell: (team) => teamHeader(team, derived.categories.get(team.id)),
              },
              ...derived.schedule.teams.map((other) => ({
                  key: other.id,
                  header: <span className="whitespace-nowrap">{other.name}</span>,
                  numeric: true,
                  cell: (team: Team) =>
                      team.id === other.id ? <span className="text-viz-muted">–</span> : derived.confrontations(team.id, other.id),
              })),
          ]
        : [];

    return (
        <DataGate phase={schedule === undefined ? "loading" : schedule.teams.length === 0 ? "empty" : "ready"}>
            {derived && (
                <div className="flex flex-col gap-4">
                    <Summary tournament={derived} />
                    <section className="flex flex-col gap-2">
                        <h2>Matches per team</h2>
                        <p className="text-sm text-viz-muted">
                            Every team should play about as many matches as the others, never twice on one day, and
                            never on a day it is unavailable.
                        </p>
                        <div className="overflow-x-auto">
                            <DataTable columns={summaryColumns} rows={derived.summaries} rowKey={(s) => s.team.id} />
                        </div>
                    </section>
                    <section className="flex flex-col gap-2">
                        <h2>Confrontations</h2>
                        <p className="text-sm text-viz-muted">
                            How many days each pair of teams both play. The more even these counts, the better.
                        </p>
                        <div className="overflow-x-auto">
                            <DataTable columns={confrontationColumns} rows={derived.schedule.teams} rowKey={(t) => t.id} />
                        </div>
                    </section>
                </div>
            )}
        </DataGate>
    );
}
