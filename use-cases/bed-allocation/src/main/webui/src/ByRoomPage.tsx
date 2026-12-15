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
    PopoverFacet,
    PopoverHeader,
    PopoverValue,
    Readout,
    Swatch,
    Timeline,
    type TimelineBandProps,
    type TimelineGroupProps,
    type TimelineItemProps,
    TimelineItemChip,
    TimelineItemMark,
    TimelineRowHeader,
} from "@timefoldai/viz-react";
import { useMemo } from "react";

import {
    type BedPlan,
    type BedPlanInput,
    type BedPlanOutput,
    type BedRow,
    bedRows,
    extraPreferredEquipments,
    formatNights,
    GENDER_CATEGORY,
    GENDER_LABEL,
    GENDER_LIMITATION_LABEL,
    type Gender,
    isAssigned,
    planWindow,
    specialtyCategories,
    type Stay,
    stayLabel,
    stayNights,
    toEpochMillis,
    weekendSpans,
} from "./bedplan.ts";

const DAY_MILLIS = 86_400_000;

// The old page would not zoom in past three days.
const TIMELINE_OPTIONS = { autoScaleAxis: true, zoom: { min: 3 * DAY_MILLIS, max: 366 * DAY_MILLIS } };

const genderColor = (gender: Gender) => `var(--viz-cat-${GENDER_CATEGORY[gender]})`;

/**
 * The bed plan read the way the old "By room" tab did: one row per bed, grouped by
 * room, each stay a bar from arrival to departure coloured by the patient's gender;
 * the stays without a bed are listed below the chart.
 */
export default function ByRoomPage() {
    const { mergedData: plan } = useDataSet<BedPlanInput, BedPlanOutput, BedPlan>();

    const { rows, items, groups, bands, window, unassigned, specialties } = useMemo(() => {
        const rows = bedRows(plan);
        const stays = plan?.stays ?? [];
        const rowByBedId = new Map(rows.map((row) => [row.bed.id, row]));
        const specialties = specialtyCategories(stays);
        const window = planWindow(stays);

        const groups: TimelineGroupProps[] = rows.map((row, order) => ({
            id: row.bed.id,
            label: `${row.room.name} bed ${row.number}`,
            order,
            popover: <RoomPopover row={row} />,
            children: (
                <TimelineRowHeader label={row.room.name} detail={`Bed ${row.number}`} note={row.department.name}>
                    {(row.room.equipments ?? []).toSorted().map((equipment) => (
                        <Badge key={equipment}>{equipment}</Badge>
                    ))}
                </TimelineRowHeader>
            ),
        }));

        const items: TimelineItemProps[] = stays.flatMap((stay) => {
            const row = stay.bedId ? rowByBedId.get(stay.bedId) : undefined;
            const start = toEpochMillis(stay.arrivalDate);
            const end = toEpochMillis(stay.departureDate);
            if (!row || start === undefined || end === undefined) return [];
            return [{
                id: stay.id,
                group: row.bed.id,
                start,
                end: Math.max(end, start + DAY_MILLIS),
                label: `${stay.patientName}, ${stay.specialty}`,
                popover: <StayPopover stay={stay} row={row} specialty={specialties.get(stay.specialty)} />,
                children: (
                    <TimelineItemChip
                        label={stayLabel(stay)}
                        time={stay.specialty}
                        leading={stay.pinned ? <TimelineItemMark variant="pinned" /> : <Swatch color={genderColor(stay.patientGender)} />}
                    />
                ),
            }];
        });

        // Weekends are shaded across every bed, as the old page did.
        const bands: TimelineBandProps[] = rows.flatMap((row) =>
            weekendSpans(window).map((span) => ({
                id: `${row.bed.id}-weekend-${span.start}`,
                group: row.bed.id,
                start: span.start,
                end: span.end,
                state: "neutral" as const,
                fill: "shade" as const,
            })),
        );

        return { rows, items, groups, bands, window, unassigned: stays.filter((stay) => !isAssigned(stay)), specialties };
    }, [plan]);

    return (
        <DataGate phase={plan === undefined ? "loading" : rows.length === 0 ? "empty" : "ready"}>
            <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center gap-3">
                    <Readout>{plan?.stays.length} stays</Readout>
                    <Readout>{rows.length} beds</Readout>
                    <Readout>
                        {plan?.departments.length} {plan?.departments.length === 1 ? "department" : "departments"}
                    </Readout>
                    {unassigned.length > 0 && <Badge state="warning">{unassigned.length} unassigned</Badge>}
                </div>
                <ul className="flex flex-wrap items-center gap-4 text-sm" aria-label="Legend">
                    {(Object.keys(GENDER_CATEGORY) as Gender[]).map((gender) => (
                        <li key={gender} className="flex items-center gap-2">
                            <Swatch color={genderColor(gender)} />
                            {GENDER_LABEL[gender]} patient
                        </li>
                    ))}
                    <li className="flex items-center gap-2">
                        <TimelineItemMark variant="pinned" />
                        Pinned stay
                    </li>
                </ul>
                <Timeline
                    aria-label="Stays by bed"
                    items={items}
                    groups={groups}
                    bands={bands}
                    legend={[{ id: "weekend", label: "Weekend", swatch: "shade", state: "neutral" }]}
                    options={TIMELINE_OPTIONS}
                    defaultVisibleRange={window}
                    pageSize={15}
                    searchable
                />
                <UnassignedStays stays={unassigned} specialties={specialties} />
            </div>
        </DataGate>
    );
}

function EquipmentBadges({ stay }: { stay: Stay }) {
    return (
        <span className="flex flex-wrap gap-1">
            {(stay.patientRequiredEquipments ?? []).toSorted().map((equipment) => (
                <Badge key={`r-${equipment}`} state="positive">{equipment}</Badge>
            ))}
            {extraPreferredEquipments(stay).map((equipment) => (
                <Badge key={`p-${equipment}`}>{equipment}</Badge>
            ))}
        </span>
    );
}

function UnassignedStays({ stays, specialties }: { stays: Stay[]; specialties: Map<string, VizCategory> }) {
    if (stays.length === 0) {
        return (
            <Alert variant="success">
                <AlertTitle>All stays have been assigned!</AlertTitle>
            </Alert>
        );
    }

    const sorted = stays.toSorted((a, b) => a.arrivalDate.localeCompare(b.arrivalDate) || a.id.localeCompare(b.id));
    const columns: DataTableColumn<Stay>[] = [
        { key: "patient", header: "Patient", rowHeader: true, cell: stayLabel, value: (stay) => stay.patientName },
        { key: "age", header: "Age", numeric: true, cell: (stay) => stay.patientAge },
        { key: "nights", header: "Length", numeric: true, cell: (stay) => formatNights(stayNights(stay)) },
        { key: "arrival", header: "Arrival", cell: (stay) => stay.arrivalDate },
        { key: "departure", header: "Departure", cell: (stay) => stay.departureDate },
        {
            key: "specialty",
            header: "Specialty",
            cell: (stay) => <Badge category={specialties.get(stay.specialty)}>{stay.specialty}</Badge>,
            value: (stay) => stay.specialty,
        },
        { key: "equipment", header: "Required / preferred equipment", cell: (stay) => <EquipmentBadges stay={stay} /> },
        {
            key: "capacity",
            header: "Preferred max room size",
            numeric: true,
            cell: (stay) => stay.patientPreferredMaximumRoomCapacity ?? "",
        },
    ];

    return (
        <section className="flex flex-col gap-2">
            <h2>Unassigned stays ({stays.length})</h2>
            <p className="text-sm text-viz-muted">
                Required equipment is shown in green, preferred equipment in grey.
            </p>
            <div className="overflow-x-auto">
                <DataTable columns={columns} rows={sorted} rowKey={(stay) => stay.id} size="sm" />
            </div>
        </section>
    );
}

function StayPopover({ stay, row, specialty }: { stay: Stay; row: BedRow; specialty?: VizCategory }) {
    const required = stay.patientRequiredEquipments ?? [];
    const preferred = extraPreferredEquipments(stay);
    return (
        <>
            <PopoverHeader subtitle={`${GENDER_LABEL[stay.patientGender]}, ${stay.patientAge} years`}>
                {stay.patientName}
            </PopoverHeader>
            <PopoverDataGrid>
                <PopoverDataGridItem label="Arrival" value={stay.arrivalDate} />
                <PopoverDataGridItem label="Departure" value={stay.departureDate} />
                <PopoverDataGridItem label="Length" value={formatNights(stayNights(stay))} />
                <PopoverDataGridItem label="Bed" value={`${row.room.name}, bed ${row.number}`} />
                <PopoverDataGridItem label="Department" value={row.department.name} />
                {stay.patientPreferredMaximumRoomCapacity != null && (
                    <PopoverDataGridItem label="Max room size" value={stay.patientPreferredMaximumRoomCapacity} />
                )}
            </PopoverDataGrid>
            <PopoverFacet label="Specialty">
                <Badge category={specialty}>{stay.specialty}</Badge>
            </PopoverFacet>
            {required.length > 0 && (
                <PopoverFacet label="Requires">
                    <PopoverValue>{required.toSorted().join(", ")}</PopoverValue>
                </PopoverFacet>
            )}
            {preferred.length > 0 && (
                <PopoverFacet label="Prefers">
                    <PopoverValue>{preferred.join(", ")}</PopoverValue>
                </PopoverFacet>
            )}
            {stay.pinned && (
                <PopoverFacet label="Flags">
                    <Badge>Pinned</Badge>
                </PopoverFacet>
            )}
        </>
    );
}

function RoomPopover({ row }: { row: BedRow }) {
    const { room, department } = row;
    const equipments = room.equipments ?? [];
    const specialties = Object.entries(department.specialtyToPriority ?? {})
        .toSorted(([a, pa], [b, pb]) => pa - pb || a.localeCompare(b))
        .map(([specialty, priority]) => `${specialty} (${priority})`);
    const ages = [department.minimumAge, department.maximumAge];
    return (
        <>
            <PopoverHeader subtitle={department.name}>{`${room.name}, bed ${row.number}`}</PopoverHeader>
            <PopoverDataGrid>
                <PopoverDataGridItem label="Room size" value={`${room.capacity} beds`} />
                <PopoverDataGridItem label="Gender" value={GENDER_LIMITATION_LABEL[room.genderLimitation]} />
                {(ages[0] != null || ages[1] != null) && (
                    <PopoverDataGridItem label="Ages" value={`${ages[0] ?? 0} to ${ages[1] ?? "any"}`} />
                )}
            </PopoverDataGrid>
            {equipments.length > 0 && (
                <PopoverFacet label="Equipment">
                    <PopoverValue>{equipments.toSorted().join(", ")}</PopoverValue>
                </PopoverFacet>
            )}
            {specialties.length > 0 && (
                <PopoverFacet label="Specialties">
                    <PopoverValue>{specialties.join(", ")}</PopoverValue>
                </PopoverFacet>
            )}
        </>
    );
}
