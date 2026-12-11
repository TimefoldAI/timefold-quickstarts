// The Service module's score analysis (GET /v1/<resource>/{id}/score-analysis),
// available when the app runs with Timefold Solver Enterprise (-Denterprise).
// The contract is the same for every model; only the justification details differ.
// Every field is optional in the OpenAPI spec, so every read below has a fallback.

export interface ScoreAnalysis {
    score?: string | null;
    constraints?: {
        id?: string | null;
        name?: string | null;
        weight?: string | null;
        score?: string | null;
        matchCount?: number | null;
        matches?: { score?: string | null; justification?: { description?: string | null } | null }[] | null;
    }[] | null;
}

/** One constraint, reduced to what the panel shows. */
export interface ConstraintImpact {
    key: string;
    name: string;
    /** The score level the constraint weighs on, such as "hard" or "soft". */
    level: string;
    /** The constraint's weight on that level. */
    weight: number;
    /** The constraint's total score on that level: negative is a penalty. */
    impact: number;
    matchCount: number;
    /** What each match is about, when the analysis was requested with justifications. */
    matches: string[];
}

/** Splits a score such as "0hard/-11soft" or "-1.5medium" into its levels, in order. */
export function parseScore(score: string | null | undefined): { level: string; value: number }[] {
    return [...(score ?? "").matchAll(/(-?\d+(?:\.\d+)?)([a-z]+)/gi)].map(([, value, level]) => ({
        level: level!.toLowerCase(),
        value: Number(value),
    }));
}

/**
 * Every constraint with the level it weighs on and its impact there, most
 * severe first: by level (hard before soft), then by how much it costs.
 */
export function constraintImpacts(analysis: ScoreAnalysis): ConstraintImpact[] {
    const levelOrder = parseScore(analysis.score).map((part) => part.level);
    const impacts = (analysis.constraints ?? []).map((constraint, index) => {
        const weights = parseScore(constraint.weight);
        // A constraint weighs on the first level its weight is not zero on.
        const weighted = weights.find((part) => part.value !== 0) ?? weights.at(-1) ?? { level: "", value: 0 };
        const impact = parseScore(constraint.score).find((part) => part.level === weighted.level)?.value ?? 0;
        const matches = (constraint.matches ?? []).map(
            (match) => match.justification?.description ?? match.score ?? "",
        );
        return {
            key: constraint.id ?? constraint.name ?? String(index),
            name: constraint.name ?? constraint.id ?? "Unnamed constraint",
            level: weighted.level,
            weight: weighted.value,
            impact,
            matchCount: constraint.matchCount ?? matches.length,
            matches,
        };
    });
    const rank = (level: string) => {
        const index = levelOrder.indexOf(level);
        return index === -1 ? levelOrder.length : index;
    };
    return impacts.sort(
        (a, b) => rank(a.level) - rank(b.level) || Math.abs(b.impact) - Math.abs(a.impact) || a.name.localeCompare(b.name),
    );
}

/** A broken hard constraint makes the solution infeasible. */
export function isBroken(constraint: ConstraintImpact): boolean {
    return constraint.level === "hard" && constraint.impact < 0;
}
