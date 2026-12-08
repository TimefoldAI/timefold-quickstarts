import { type VizCategory } from "@timefoldai/viz-core";
import { useDataSet } from "@timefoldai/viz-platform";
import { Badge, DataGate, DataTable, type DataTableColumn, Readout, Swatch } from "@timefoldai/viz-react";
import { type ReactNode, useMemo } from "react";
import { TbHome, TbPlaneDeparture } from "react-icons/tb";

import {
    classicsOffPeak,
    type Fixture,
    fixturesByRoundAndTeam,
    isAssigned,
    type LeagueSchedule,
    type LeagueScheduleInput,
    type LeagueScheduleOutput,
    type Match,
    MATCH_CATEGORIES,
    matchCategory,
    type Round,
    roundLabel,
    type Team,
} from "./league.ts";

/** What a view's grid needs to draw its cells. */
interface ViewContext {
    teams: Team[];
    teamName: (teamId: string) => string;
    fixtures: Map<number, Map<string, Fixture[]>>;
    matchesIn: (roundIndex: number) => Match[];
}

/** One way of reading the season: rounds down, and per view what goes across. */
export interface ScheduleView {
    value: string;
    label: string;
    columns: (context: ViewContext) => DataTableColumn<Round>[];
}

export const VIEWS: ScheduleView[] = [
    {
        // The old page's one view: a row per team, its opponent and venue in each round.
        value: "teams",
        label: "By team",
        columns: ({ teams, teamName, fixtures }) =>
            teams.map((team) => ({
                key: team.id,
                header: team.name,
                cell: (round: Round) => (
                    <div className="flex min-w-32 flex-col gap-1">
                        {(fixtures.get(round.index)?.get(team.id) ?? []).map((fixture) => (
                            <MatchCard
                                key={fixture.match.id}
                                category={matchCategory(fixture.match)}
                                title={matchTitle(fixture.match, teamName)}
                            >
                                {fixture.atHome ? (
                                    <TbHome aria-label="Home match" className="shrink-0" />
                                ) : (
                                    <TbPlaneDeparture aria-label="Away match" className="shrink-0" />
                                )}
                                <span className="truncate">{teamName(fixture.opponentId)}</span>
                            </MatchCard>
                        ))}
                    </div>
                ),
            })),
    },
    {
        value: "rounds",
        label: "By round",
        columns: ({ teamName, matchesIn }) => [
            {
                key: "matches",
                header: "Matches (home vs away)",
                cell: (round: Round) => (
                    <div className="flex flex-wrap gap-1">
                        {matchesIn(round.index).map((match) => (
                            <MatchCard key={match.id} category={matchCategory(match)}>
                                {matchTitle(match, teamName)}
                            </MatchCard>
                        ))}
                    </div>
                ),
            },
        ],
    },
];

function matchTitle(match: Match, teamName: (teamId: string) => string): string {
    return `${teamName(match.homeTeamId)} vs ${teamName(match.awayTeamId)}`;
}

export default function SchedulePage({ view }: { view: ScheduleView }) {
    const { mergedData: schedule } = useDataSet<LeagueScheduleInput, LeagueScheduleOutput, LeagueSchedule>();

    const { rounds, context, unassigned, offPeak } = useMemo(() => {
        const matches = schedule?.matches ?? [];
        const nameById = new Map((schedule?.teams ?? []).map((team) => [team.id, team.name]));
        const byRound = new Map<number, Match[]>();
        for (const match of matches.filter(isAssigned)) {
            byRound.set(match.roundIndex!, [...(byRound.get(match.roundIndex!) ?? []), match]);
        }
        const context: ViewContext = {
            teams: [...(schedule?.teams ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
            teamName: (teamId) => nameById.get(teamId) ?? teamId,
            fixtures: fixturesByRoundAndTeam(matches),
            matchesIn: (roundIndex) => byRound.get(roundIndex) ?? [],
        };
        return {
            rounds: [...(schedule?.rounds ?? [])].sort((a, b) => a.index - b.index),
            context,
            unassigned: matches.filter((match) => !isAssigned(match)),
            offPeak: schedule ? classicsOffPeak(schedule).length : 0,
        };
    }, [schedule]);

    const tableColumns: DataTableColumn<Round>[] = [
        {
            key: "round",
            header: "Round",
            rowHeader: true,
            cell: (round) => (
                <div className="flex flex-col items-start gap-1 whitespace-nowrap">
                    {roundLabel(round.index)}
                    {round.weekendOrHoliday && <Badge>Weekend</Badge>}
                </div>
            ),
        },
        ...view.columns(context),
    ];

    return (
        <DataGate phase={schedule === undefined ? "loading" : rounds.length === 0 ? "empty" : "ready"}>
            <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center gap-3">
                    <Readout>{schedule?.matches.length} matches</Readout>
                    <Readout>{schedule?.rounds.length} rounds</Readout>
                    <Readout>{schedule?.teams.length} teams</Readout>
                    {unassigned.length > 0 ? (
                        <Badge state="warning">{unassigned.length} unassigned</Badge>
                    ) : (
                        <Badge state="positive">All matches assigned</Badge>
                    )}
                    {offPeak > 0 && <Badge state="warning">{offPeak} classics off peak</Badge>}
                </div>
                <ul className="flex flex-wrap items-center gap-4 text-sm" aria-label="Legend">
                    <li className="flex items-center gap-2">
                        <Swatch color={`var(--viz-cat-${MATCH_CATEGORIES.regular})`} />
                        Regular match
                    </li>
                    <li className="flex items-center gap-2">
                        <Swatch color={`var(--viz-cat-${MATCH_CATEGORIES.classic})`} />
                        Classic match (belongs on a weekend or holiday)
                    </li>
                    {view.value === "teams" && (
                        <>
                            <li className="flex items-center gap-2">
                                <TbHome aria-hidden /> Home
                            </li>
                            <li className="flex items-center gap-2">
                                <TbPlaneDeparture aria-hidden /> Away
                            </li>
                        </>
                    )}
                </ul>
                <div className="overflow-x-auto">
                    <DataTable columns={tableColumns} rows={rounds} rowKey={(round) => round.index} />
                </div>
                {unassigned.length > 0 && (
                    <section className="flex flex-col gap-2">
                        <h2>Unassigned matches</h2>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                            {unassigned.map((match) => (
                                <MatchCard key={match.id} category={matchCategory(match)}>
                                    {matchTitle(match, context.teamName)}
                                </MatchCard>
                            ))}
                        </div>
                    </section>
                )}
            </div>
        </DataGate>
    );
}

/** A match, tinted regular or classic so classics stand out across the grid. */
function MatchCard({ category, title, children }: { category: VizCategory; title?: string; children: ReactNode }) {
    const tint = `var(--viz-cat-${category})`;
    return (
        <div
            className="flex items-center gap-1.5 rounded-md px-2 py-1 text-sm"
            title={title}
            style={{ borderLeft: `4px solid ${tint}`, background: `color-mix(in oklab, ${tint} 14%, transparent)` }}
        >
            {children}
        </div>
    );
}
