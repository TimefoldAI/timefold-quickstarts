import { indexBy, type VizCategory } from "@timefoldai/viz-core";

// The Models API contract, mirroring the DTOs in org.acme.sportsleagueschedule.dto.

/** One matchday. Rounds are played back to back, in index order. */
export interface Round {
    /** Position of the round in the season, starting at 0. */
    index: number;
    weekendOrHoliday: boolean;
}

export interface Team {
    id: string;
    name: string;
    /** Kilometres from this team's venue to every other team's venue, keyed by that team's ID. */
    distanceToTeam: Record<string, number>;
}

export interface Match {
    id: string;
    homeTeamId: string;
    awayTeamId: string;
    classicMatch: boolean;
    roundIndex?: number | null;
}

export interface LeagueScheduleInput {
    rounds: Round[];
    teams: Team[];
    matches: Match[];
}

export interface LeagueScheduleOutput {
    matches: Pick<Match, "id" | "roundIndex">[];
}

/** What every page reads: the input with the solver's round per match folded onto its matches. */
export type LeagueSchedule = LeagueScheduleInput;

/**
 * The output only carries each match's roundIndex, not the problem itself, so
 * it is folded back onto the input before anything is drawn. Called with no
 * output before the first solve.
 */
export function mergeLeagueSchedule(
    input: LeagueScheduleInput,
    output: LeagueScheduleOutput | undefined,
): LeagueSchedule {
    const assignments = indexBy(output?.matches ?? [], (match) => match.id);
    return {
        ...input,
        matches: (input?.matches ?? []).map((match) => {
            const assignment = assignments.get(match.id);
            return assignment ? { ...match, roundIndex: assignment.roundIndex } : match;
        }),
    };
}

export function isAssigned(match: Match): boolean {
    return match.roundIndex != null;
}

/** Rounds are 0-based in the API; people count matchdays from 1. */
export function roundLabel(roundIndex: number): string {
    return `Round ${roundIndex + 1}`;
}

/** Regular and classic matches each get their own palette colour, as in the old page's two colours. */
export const MATCH_CATEGORIES: Record<"regular" | "classic", VizCategory> = { regular: 1, classic: 2 };

export function matchCategory(match: Match): VizCategory {
    return match.classicMatch ? MATCH_CATEGORIES.classic : MATCH_CATEGORIES.regular;
}

/** A classic belongs on a weekend or holiday round; these are the assigned ones that are not. */
export function classicsOffPeak(schedule: LeagueSchedule): Match[] {
    const peakRounds = new Set(schedule.rounds.filter((round) => round.weekendOrHoliday).map((round) => round.index));
    return schedule.matches.filter((match) => match.classicMatch && isAssigned(match) && !peakRounds.has(match.roundIndex!));
}

/** One team's side of a match: who it plays and whether it hosts. */
export interface Fixture {
    match: Match;
    opponentId: string;
    atHome: boolean;
}

/**
 * Every assigned match, seen from both teams' sides, keyed by round index and
 * then team ID. A team normally has one fixture per round; more is a clash the
 * solver could not avoid, so the list keeps them all.
 */
export function fixturesByRoundAndTeam(matches: Match[]): Map<number, Map<string, Fixture[]>> {
    const byRound = new Map<number, Map<string, Fixture[]>>();
    const add = (roundIndex: number, teamId: string, fixture: Fixture) => {
        const byTeam = byRound.get(roundIndex) ?? new Map<string, Fixture[]>();
        byRound.set(roundIndex, byTeam);
        byTeam.set(teamId, [...(byTeam.get(teamId) ?? []), fixture]);
    };
    for (const match of matches.filter(isAssigned)) {
        add(match.roundIndex!, match.homeTeamId, { match, opponentId: match.awayTeamId, atHome: true });
        add(match.roundIndex!, match.awayTeamId, { match, opponentId: match.homeTeamId, atHome: false });
    }
    return byRound;
}
