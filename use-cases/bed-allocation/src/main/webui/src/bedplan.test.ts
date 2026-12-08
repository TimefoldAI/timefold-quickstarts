import { describe, expect, it } from "vitest";

import {
    type BedPlanInput,
    bedRows,
    extraPreferredEquipments,
    mergeBedPlan,
    planWindow,
    specialtyCategories,
    type Stay,
    stayLabel,
    stayNights,
    toEpochMillis,
    weekendSpans,
} from "./bedplan.ts";

const stay = (overrides: Partial<Stay>): Stay => ({
    id: "s",
    patientName: "Jane Doe",
    patientGender: "FEMALE",
    patientAge: 40,
    arrivalDate: "2024-03-04",
    departureDate: "2024-03-07",
    specialty: "Cardiology",
    ...overrides,
});

const input: BedPlanInput = {
    departments: [
        {
            id: "d1",
            name: "Department 1",
            rooms: [
                { id: "r1", name: "Room 1", capacity: 2, genderLimitation: "ANY_GENDER", beds: [{ id: "b1" }, { id: "b2" }] },
                { id: "r2", name: "Room 2", capacity: 1, genderLimitation: "MALE_ONLY", beds: [{ id: "b3" }] },
            ],
        },
    ],
    stays: [stay({ id: "s1" }), stay({ id: "s2", patientName: "John Doe", patientGender: "MALE", specialty: "Neurology" })],
};

describe("mergeBedPlan", () => {
    it("returns the input as-is before the first solve", () => {
        expect(mergeBedPlan(input, undefined)).toEqual(input);
    });

    it("folds each stay's bed onto the input, keeping input order and details", () => {
        const merged = mergeBedPlan(input, { stays: [{ id: "s2", bedId: "b3" }] });

        expect(merged.stays).toEqual([input.stays[0], { ...input.stays[1], bedId: "b3" }]);
        expect(merged.departments).toBe(input.departments);
    });

    it("clears a bed the solver left unassigned", () => {
        const assigned = { ...input, stays: [stay({ id: "s1", bedId: "b1" })] };

        expect(mergeBedPlan(assigned, { stays: [{ id: "s1", bedId: null }] }).stays[0]!.bedId).toBeNull();
    });
});

describe("bedRows", () => {
    it("lists every bed in room order, numbered within its room", () => {
        const rows = bedRows(input);

        expect(rows.map((row) => [row.bed.id, row.room.id, row.number])).toEqual([
            ["b1", "r1", 1],
            ["b2", "r1", 2],
            ["b3", "r2", 1],
        ]);
        expect(rows[0]!.department.id).toBe("d1");
    });

    it("is empty without a plan", () => {
        expect(bedRows(undefined)).toEqual([]);
    });
});

describe("dates", () => {
    it("counts the nights of a stay", () => {
        expect(stayNights(stay({}))).toBe(3);
    });

    it("parses an ISO date to local midnight", () => {
        expect(toEpochMillis("2024-03-04")).toBe(new Date(2024, 2, 4).getTime());
        expect(toEpochMillis(undefined)).toBeUndefined();
    });

    it("spans the first arrival to the last departure", () => {
        const window = planWindow([stay({ arrivalDate: "2024-03-05" }), stay({ departureDate: "2024-03-10" })]);

        expect(window).toEqual({ start: new Date(2024, 2, 4).getTime(), end: new Date(2024, 2, 10).getTime() });
        expect(planWindow([])).toBeUndefined();
    });

    it("shades each Saturday and Sunday overlapping the window", () => {
        // Wednesday 6 March to Wednesday 13 March 2024: one weekend, 9 and 10 March.
        const spans = weekendSpans({ start: new Date(2024, 2, 6).getTime(), end: new Date(2024, 2, 13).getTime() });

        expect(spans).toEqual([{ start: new Date(2024, 2, 9).getTime(), end: new Date(2024, 2, 11).getTime() }]);
    });

    it("includes the weekend the window starts in", () => {
        const spans = weekendSpans({ start: new Date(2024, 2, 10).getTime(), end: new Date(2024, 2, 12).getTime() });

        expect(spans[0]).toEqual({ start: new Date(2024, 2, 9).getTime(), end: new Date(2024, 2, 11).getTime() });
    });
});

describe("labels and colours", () => {
    it("labels a stay with the patient's name and gender initial", () => {
        expect(stayLabel(stay({}))).toBe("Jane Doe (F)");
    });

    it("gives distinct specialties distinct colours, apart from the gender colours", () => {
        const categories = specialtyCategories(input.stays);

        expect(categories.get("Cardiology")).not.toBe(categories.get("Neurology"));
        expect([...categories.values()]).not.toContain(1);
        expect([...categories.values()]).not.toContain(2);
    });

    it("lists only the preferred equipment that is not also required", () => {
        const s = stay({ patientRequiredEquipments: ["OXYGEN"], patientPreferredEquipments: ["TELEMETRY", "OXYGEN", "NITROGEN"] });

        expect(extraPreferredEquipments(s)).toEqual(["NITROGEN", "TELEMETRY"]);
    });
});
