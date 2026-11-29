package com.gary.bilibili.video.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;

import java.util.List;

public final class WatchHistoryRequests {

    private WatchHistoryRequests() {
    }

    public record Progress(@PositiveOrZero int positionMs, @Positive int durationMs, boolean completed) {
        @AssertTrue
        public boolean isPositionWithinDuration() {
            return positionMs <= durationMs;
        }
    }

    public record Update(
            @NotNull @Pattern(regexp = "0|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}") String revision,
            @NotNull @Valid Progress progress) {
    }

    public record LegacyEntry(@Positive long videoId, @NotNull @Valid Progress progress) {
    }

    public record Import(@NotNull @Size(max = 100) List<@NotNull @Valid LegacyEntry> items) {
    }
}
