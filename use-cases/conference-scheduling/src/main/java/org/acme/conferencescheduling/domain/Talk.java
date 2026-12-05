package org.acme.conferencescheduling.domain;

import static java.util.Collections.emptyList;

import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import java.util.SequencedSet;

import ai.timefold.solver.core.api.domain.common.PlanningId;
import ai.timefold.solver.core.api.domain.entity.PlanningEntity;
import ai.timefold.solver.core.api.domain.valuerange.ValueRangeProvider;
import ai.timefold.solver.core.api.domain.variable.PlanningVariable;

@PlanningEntity
public class Talk {

    @PlanningId
    private String code;
    private String title;
    private TalkType talkType;
    private static final SequencedSet<?> EMPTY_SET = Collections.unmodifiableSequencedSet(new LinkedHashSet<>(0));

    private List<Speaker> speakers = emptyList();
    private SequencedSet<String> themeTrackTags;
    private SequencedSet<String> sectorTags;
    private SequencedSet<String> audienceTypes;
    private int audienceLevel;
    private SequencedSet<String> contentTags;
    private String language;
    private SequencedSet<String> requiredTimeslotTags;
    private SequencedSet<String> preferredTimeslotTags;
    private SequencedSet<String> prohibitedTimeslotTags;
    private SequencedSet<String> undesiredTimeslotTags;
    private SequencedSet<String> requiredRoomTags;
    private SequencedSet<String> preferredRoomTags;
    private SequencedSet<String> prohibitedRoomTags;
    private SequencedSet<String> undesiredRoomTags;
    private SequencedSet<String> mutuallyExclusiveTalksTags;
    private SequencedSet<Talk> prerequisiteTalks;
    private int favoriteCount;
    private int crowdControlRisk;

    @PlanningVariable
    private Timeslot timeslot;

    @PlanningVariable
    private Room room;

    public Talk() {
    }

    public Talk(String code, String title, TalkType talkType, List<Speaker> speakers,
            SequencedSet<String> themeTrackTags, SequencedSet<String> sectorTags, SequencedSet<String> audienceTypes,
            int audienceLevel, SequencedSet<String> contentTags, String language,
            SequencedSet<String> requiredTimeslotTags, SequencedSet<String> preferredTimeslotTags,
            SequencedSet<String> prohibitedTimeslotTags, SequencedSet<String> undesiredTimeslotTags,
            SequencedSet<String> requiredRoomTags, SequencedSet<String> preferredRoomTags,
            SequencedSet<String> prohibitedRoomTags, SequencedSet<String> undesiredRoomTags,
            SequencedSet<String> mutuallyExclusiveTalksTags, SequencedSet<Talk> prerequisiteTalks, int favoriteCount,
            int crowdControlRisk) {
        this.code = code;
        this.title = title;
        this.talkType = talkType;
        this.speakers = speakers;
        this.themeTrackTags = themeTrackTags;
        this.sectorTags = sectorTags;
        this.audienceTypes = audienceTypes;
        this.audienceLevel = audienceLevel;
        this.contentTags = contentTags;
        this.language = language;
        this.requiredTimeslotTags = requiredTimeslotTags;
        this.preferredTimeslotTags = preferredTimeslotTags;
        this.prohibitedTimeslotTags = prohibitedTimeslotTags;
        this.undesiredTimeslotTags = undesiredTimeslotTags;
        this.requiredRoomTags = requiredRoomTags;
        this.preferredRoomTags = preferredRoomTags;
        this.prohibitedRoomTags = prohibitedRoomTags;
        this.undesiredRoomTags = undesiredRoomTags;
        this.mutuallyExclusiveTalksTags = mutuallyExclusiveTalksTags;
        this.prerequisiteTalks = prerequisiteTalks;
        this.favoriteCount = favoriteCount;
        this.crowdControlRisk = crowdControlRisk;
    }

    @ValueRangeProvider
    public List<Timeslot> getTimeslotRange() {
        return talkType.compatibleTimeslots();
    }

    @ValueRangeProvider
    public List<Room> getRoomRange() {
        return talkType.compatibleRooms();
    }

    public int overlappingThemeTrackCount(Talk other) {
        return overlappingCount(getThemeTrackTags(), other.getThemeTrackTags());
    }

    @SuppressWarnings("unchecked")
    private static <T> SequencedSet<T> emptyIfNull(SequencedSet<T> set) {
        return set == null ? (SequencedSet<T>) EMPTY_SET : set;
    }

    private static <T> int overlappingCount(Collection<T> left, Collection<T> right) {
        if (left.isEmpty() || right.isEmpty()) {
            return 0;
        }
        int overlappingCount = 0;
        for (T t : left) {
            if (right.contains(t)) {
                overlappingCount++;
            }
        }
        return overlappingCount;
    }

    public int overlappingSectorCount(Talk other) {
        return overlappingCount(getSectorTags(), other.getSectorTags());
    }

    public int overlappingAudienceTypeCount(Talk other) {
        return overlappingCount(getAudienceTypes(), other.getAudienceTypes());

    }

    public int overlappingContentCount(Talk other) {
        return overlappingCount(getContentTags(), other.getContentTags());

    }

    public int missingRequiredTimeslotTagCount() {
        if (timeslot == null) {
            return 0;
        }
        return missingCount(getRequiredTimeslotTags(), timeslot.getTags());

    }

    private static <T> int missingCount(Collection<T> required, Collection<T> available) {
        if (required.isEmpty()) {
            return 0; // If no items are required, none can be missing.
        }
        if (available.isEmpty()) {
            return required.size(); // All the items are missing.
        }
        int missingCount = 0;
        for (T t : required) {
            if (!available.contains(t)) {
                missingCount++;
            }
        }
        return missingCount;
    }

    public int missingPreferredTimeslotTagCount() {
        if (timeslot == null) {
            return 0;
        }
        return missingCount(getPreferredTimeslotTags(), timeslot.getTags());
    }

    public int prevailingProhibitedTimeslotTagCount() {
        if (timeslot == null) {
            return 0;
        }
        return overlappingCount(getProhibitedTimeslotTags(), timeslot.getTags());
    }

    public int prevailingUndesiredTimeslotTagCount() {
        if (timeslot == null) {
            return 0;
        }
        return overlappingCount(getUndesiredTimeslotTags(), timeslot.getTags());
    }

    public int missingRequiredRoomTagCount() {
        if (room == null) {
            return 0;
        }
        return missingCount(getRequiredRoomTags(), room.tags());

    }

    public int missingPreferredRoomTagCount() {
        if (room == null) {
            return 0;
        }
        return missingCount(getPreferredRoomTags(), room.tags());
    }

    public int prevailingProhibitedRoomTagCount() {
        if (room == null) {
            return 0;
        }
        return overlappingCount(getProhibitedRoomTags(), room.tags());

    }

    public int prevailingUndesiredRoomTagCount() {
        if (room == null) {
            return 0;
        }
        return overlappingCount(getUndesiredRoomTags(), room.tags());
    }

    public int missingSpeakerRequiredTimeslotTagCount() {
        if (timeslot == null) {
            return 0;
        }
        int count = 0;
        for (Speaker speaker : speakers) {
            count += missingCount(speaker.requiredTimeslotTags(), timeslot.getTags());
        }
        return count;
    }

    public int missingSpeakerPreferredTimeslotTagCount() {
        if (timeslot == null) {
            return 0;
        }
        int count = 0;
        for (Speaker speaker : speakers) {
            count += missingCount(speaker.preferredTimeslotTags(), timeslot.getTags());
        }
        return count;
    }

    public int prevailingSpeakerProhibitedTimeslotTagCount() {
        if (timeslot == null) {
            return 0;
        }
        int count = 0;
        for (Speaker speaker : speakers) {
            count += overlappingCount(speaker.prohibitedTimeslotTags(), timeslot.getTags());
        }
        return count;
    }

    public int prevailingSpeakerUndesiredTimeslotTagCount() {
        if (timeslot == null) {
            return 0;
        }
        int count = 0;
        for (Speaker speaker : speakers) {
            count += overlappingCount(speaker.undesiredTimeslotTags(), timeslot.getTags());
        }
        return count;
    }

    public int missingSpeakerRequiredRoomTagCount() {
        if (room == null) {
            return 0;
        }
        int count = 0;
        for (Speaker speaker : speakers) {
            count += missingCount(speaker.requiredRoomTags(), room.tags());
        }
        return count;
    }

    public int missingSpeakerPreferredRoomTagCount() {
        if (room == null) {
            return 0;
        }
        int count = 0;
        for (Speaker speaker : speakers) {
            count += missingCount(speaker.preferredRoomTags(), room.tags());
        }
        return count;
    }

    public int prevailingSpeakerProhibitedRoomTagCount() {
        if (room == null) {
            return 0;
        }
        int count = 0;
        for (Speaker speaker : speakers) {
            count += overlappingCount(speaker.prohibitedRoomTags(), room.tags());
        }
        return count;
    }

    public int prevailingSpeakerUndesiredRoomTagCount() {
        if (room == null) {
            return 0;
        }
        int count = 0;
        for (Speaker speaker : speakers) {
            count += overlappingCount(speaker.undesiredRoomTags(), room.tags());
        }
        return count;
    }

    public boolean hasUnavailableRoom() {
        if (timeslot == null || room == null) {
            return false;
        }
        return room.unavailableTimeslots().contains(timeslot);
    }

    public int overlappingMutuallyExclusiveTalksTagCount(Talk other) {
        return overlappingCount(getMutuallyExclusiveTalksTags(), other.getMutuallyExclusiveTalksTags());
    }

    public Integer getDurationInMinutes() {
        return timeslot == null ? null : timeslot.getDurationInMinutes();
    }

    public int overlappingDurationInMinutes(Talk other) {
        if (timeslot == null) {
            return 0;
        }
        if (other.getTimeslot() == null) {
            return 0;
        }
        return timeslot.getOverlapInMinutes(other.getTimeslot());
    }

    public int combinedDurationInMinutes(Talk other) {
        if (timeslot == null) {
            return 0;
        }
        if (other.getTimeslot() == null) {
            return 0;
        }
        return timeslot.getDurationInMinutes() + other.getTimeslot().getDurationInMinutes();
    }

    public String getCode() {
        return code;
    }

    public String getTitle() {
        return title;
    }

    public TalkType getTalkType() {
        return talkType;
    }

    public List<Speaker> getSpeakers() {
        return speakers;
    }

    public SequencedSet<String> getThemeTrackTags() {
        return emptyIfNull(themeTrackTags);
    }

    public SequencedSet<String> getSectorTags() {
        return emptyIfNull(sectorTags);
    }

    public SequencedSet<String> getAudienceTypes() {
        return emptyIfNull(audienceTypes);
    }

    public int getAudienceLevel() {
        return audienceLevel;
    }

    public SequencedSet<String> getContentTags() {
        return emptyIfNull(contentTags);
    }

    public String getLanguage() {
        return language;
    }

    public SequencedSet<String> getRequiredTimeslotTags() {
        return emptyIfNull(requiredTimeslotTags);
    }

    public SequencedSet<String> getPreferredTimeslotTags() {
        return emptyIfNull(preferredTimeslotTags);
    }

    public SequencedSet<String> getProhibitedTimeslotTags() {
        return emptyIfNull(prohibitedTimeslotTags);
    }

    public SequencedSet<String> getUndesiredTimeslotTags() {
        return emptyIfNull(undesiredTimeslotTags);
    }

    public boolean isScheduled() {
        return timeslot != null && room != null;
    }

    public SequencedSet<String> getRequiredRoomTags() {
        return emptyIfNull(requiredRoomTags);
    }

    public SequencedSet<String> getPreferredRoomTags() {
        return emptyIfNull(preferredRoomTags);
    }

    public SequencedSet<String> getProhibitedRoomTags() {
        return emptyIfNull(prohibitedRoomTags);
    }

    public SequencedSet<String> getUndesiredRoomTags() {
        return emptyIfNull(undesiredRoomTags);
    }

    public SequencedSet<String> getMutuallyExclusiveTalksTags() {
        return emptyIfNull(mutuallyExclusiveTalksTags);
    }

    public SequencedSet<Talk> getPrerequisiteTalks() {
        return emptyIfNull(prerequisiteTalks);
    }

    public int getFavoriteCount() {
        return favoriteCount;
    }

    public int getCrowdControlRisk() {
        return crowdControlRisk;
    }

    public Timeslot getTimeslot() {
        return timeslot;
    }

    public void setTimeslot(Timeslot timeslot) {
        this.timeslot = timeslot;
    }

    public Room getRoom() {
        return room;
    }

    public void setRoom(Room room) {
        this.room = room;
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) {
            return true;
        }
        if (!(o instanceof Talk talk)) {
            return false;
        }
        return Objects.equals(getCode(), talk.getCode());
    }

    @Override
    public int hashCode() {
        return code.hashCode();
    }

    @Override
    public String toString() {
        return code;
    }
}
