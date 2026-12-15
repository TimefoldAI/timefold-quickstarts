import { LocalDate } from "@js-joda/core";
import { indexBy, VIZ_CATEGORY_COUNT, type VizCategory } from "@timefoldai/viz-core";

// The Models API contract, mirroring the DTOs in org.acme.tournamentschedule.dto.

export interface Team {
    id: string;
    name: string;
}

/** A day a team cannot play. */
export interface Unavailability {
    teamId: string;
    /** ISO-8601 local date, e.g. "2026-12-08". */
    date: string;
}

/** A match slot on a given day, to be played by one team. */
export interface Match {
    id: string;
    /** ISO-8601 local date, e.g. "2026-12-08". */
    date: string;
    teamId?: string | null;
    pinned?: boolean | null;
}

export interface TournamentScheduleInput {
    teams: Team[];
    unavailabilities?: Unavailability[];
    matches: Match[];
}

export interface TournamentScheduleOutput {
    matches: Pick<Match, "id" | "teamId">[];
}

/** What every page reads: the input with the solver's team per match folded onto its matches. */
export interface TournamentSchedule extends TournamentScheduleInput {
    unavailabilities: Unavailability[];
}

/**
 * The output only carries each match's teamId, not the problem itself, so it
 * is folded back onto the input before anything is drawn. Called with no
 * output before the first solve.
 */
export function mergeTournamentSchedule(
    input: TournamentScheduleInput,
    output: TournamentScheduleOutput | undefined,
): TournamentSchedule {
    const assignments = indexBy(output?.matches ?? [], (match) => match.id);
    return {
        ...input,
        unavailabilities: input?.unavailabilities ?? [],
        matches: (input?.matches ?? []).map((match) => {
            const assignment = assignments.get(match.id);
            return assignment ? { ...match, teamId: assignment.teamId } : match;
        }),
    };
}

export function isAssigned(match: Match): boolean {
    return match.teamId != null;
}

/**
 * Matches are listed date-first in the input, so a match's position among the
 * others on its date is a stable, one-based "Match N" label.
 */
export function matchNumbers(matches: Match[]): Map<string, number> {
    const numberById = new Map<string, number>();
    const seenPerDate = new Map<string, number>();
    for (const match of matches) {
        const count = (seenPerDate.get(match.date) ?? 0) + 1;
        seenPerDate.set(match.date, count);
        numberById.set(match.id, count);
    }
    return numberById;
}

/** Every day that has a match or an unavailability, in calendar order. */
export function tournamentDays(schedule: TournamentSchedule): string[] {
    return [...new Set([...schedule.matches, ...schedule.unavailabilities].map((item) => item.date))].sort();
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A short label for an ISO local date, e.g. "Tue 8 Dec"; unparseable input comes back unchanged. */
export function dayLabel(isoDate: string): string {
    try {
        const date = LocalDate.parse(isoDate);
        return `${WEEKDAYS[date.dayOfWeek().ordinal()]} ${date.dayOfMonth()} ${MONTHS[date.monthValue() - 1]}`;
    } catch {
        return isoDate;
    }
}

/** One palette colour per team, in input order, so up to VIZ_CATEGORY_COUNT teams never share one. */
export function teamCategories(teams: Team[]): Map<string, VizCategory> {
    return new Map(teams.map((team, i) => [team.id, ((i % VIZ_CATEGORY_COUNT) + 1) as VizCategory]));
}

const cellKey = (date: string, teamId: string) => `${date}\u0000${teamId}`;

/** One team on one day: the matches it plays and whether it is unavailable. */
export interface DayTeamCell {
    matches: Match[];
    unavailable: boolean;
}

/** Looks up what a team does on a day; the grid's cells. */
export function dayTeamCells(schedule: TournamentSchedule): (date: string, teamId: string) => DayTeamCell {
    const matchesByCell = new Map<string, Match[]>();
    for (const match of schedule.matches.filter(isAssigned)) {
        const key = cellKey(match.date, match.teamId!);
        matchesByCell.set(key, [...(matchesByCell.get(key) ?? []), match]);
    }
    const unavailable = new Set(schedule.unavailabilities.map((u) => cellKey(u.date, u.teamId)));
    return (date, teamId) => ({
        matches: matchesByCell.get(cellKey(date, teamId)) ?? [],
        unavailable: unavailable.has(cellKey(date, teamId)),
    });
}

/** Per team, the figures the hard and medium constraints are about. */
export interface TeamSummary {
    team: Team;
    /** Matches assigned to the team. */
    matches: number;
    /** Days the team cannot play. */
    unavailableDays: number;
    /** Matches assigned on one of those days (hard constraint broken). */
    unavailableClashes: number;
    /** Days the team was given more than one match (hard constraint broken). */
    doubleBookedDays: number;
}

export function teamSummaries(schedule: TournamentSchedule): TeamSummary[] {
    const cell = dayTeamCells(schedule);
    const days = tournamentDays(schedule);
    return schedule.teams.map((team) => {
        const cells = days.map((day) => cell(day, team.id));
        return {
            team,
            matches: cells.reduce((sum, c) => sum + c.matches.length, 0),
            unavailableDays: cells.filter((c) => c.unavailable).length,
            unavailableClashes: cells.filter((c) => c.unavailable).reduce((sum, c) => sum + c.matches.length, 0),
            doubleBookedDays: cells.filter((c) => c.matches.length > 1).length,
        };
    });
}

/** The difference between the most and fewest matches any team plays; 0 is perfectly fair. */
export function assignmentCountRange(summaries: TeamSummary[]): number {
    if (summaries.length === 0) {
        return 0;
    }
    const counts = summaries.map((summary) => summary.matches);
    return Math.max(...counts) - Math.min(...counts);
}

/**
 * How often each pair of teams plays on the same day (a "confrontation"),
 * keyed by both teams' IDs in either order. Pairs that never meet are absent.
 */
export function confrontationCounts(schedule: TournamentSchedule): (teamId: string, otherTeamId: string) => number {
    const teamsByDate = new Map<string, string[]>();
    for (const match of schedule.matches.filter(isAssigned)) {
        teamsByDate.set(match.date, [...(teamsByDate.get(match.date) ?? []), match.teamId!]);
    }
    const counts = new Map<string, number>();
    for (const teamIds of teamsByDate.values()) {
        for (let i = 0; i < teamIds.length; i++) {
            for (let j = i + 1; j < teamIds.length; j++) {
                if (teamIds[i] === teamIds[j]) {
                    continue;
                }
                for (const key of [cellKey(teamIds[i]!, teamIds[j]!), cellKey(teamIds[j]!, teamIds[i]!)]) {
                    counts.set(key, (counts.get(key) ?? 0) + 1);
                }
            }
        }
    }
    return (teamId, otherTeamId) => counts.get(cellKey(teamId, otherTeamId)) ?? 0;
}
