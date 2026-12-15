using System;

namespace Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;

/// <summary>One reset or manual due date change.</summary>
internal sealed class ReviewEventSnapshotDto
{
    public long Id { get; set; }
    public string? Uid { get; set; }
    public string? CardId { get; set; }
    public string? DeckId { get; set; }
    public string? SessionId { get; set; }
    public int Kind { get; set; }
    public DateTimeOffset At { get; set; }
    public string? ParamsId { get; set; }
    public string? TzId { get; set; }
    public int? TzOffsetMinutes { get; set; }
    public ScheduleImageSnapshotDto? Before { get; set; }
    public ScheduleImageSnapshotDto? After { get; set; }
}

/// <summary>A card's scheduling fields on one side of an event.</summary>
internal sealed class ScheduleImageSnapshotDto
{
    public int State { get; set; }
    public DateTimeOffset DueDate { get; set; }
    public double? Stability { get; set; }
    public double? Difficulty { get; set; }
    public int Reps { get; set; }
    public int Lapses { get; set; }
    public int LearningStepIndex { get; set; }
    public DateTimeOffset? LastReviewedAt { get; set; }
    public DateTimeOffset? BuriedUntil { get; set; }
}
