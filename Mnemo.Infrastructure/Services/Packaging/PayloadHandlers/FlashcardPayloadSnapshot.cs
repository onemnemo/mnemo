using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;

/// <summary>Names and types are the frozen wire format so later fields are nullable or default to empty.</summary>
internal sealed class FlashcardPayloadSnapshot
{
    public List<FolderSnapshotDto> Folders { get; } = new();

    public List<DeckSnapshotDto> Decks { get; } = new();

    public List<PresetSnapshotDto> Presets { get; } = new();

    public List<CardTypeSnapshotDto> CardTypes { get; } = new();

    public List<FactSnapshotDto> Facts { get; } = new();

    public List<ReviewSnapshotDto> Reviews { get; } = new();

    /// <summary>The scheduling settings rows the reviews point at. Absent from an older package.</summary>
    public List<SchedulingSettingsSnapshotDto> SchedulingSettings { get; } = new();

    /// <summary>Absent from an older package.</summary>
    public List<ReviewEventSnapshotDto> ReviewEvents { get; } = new();

    public List<DailyStatSnapshotDto> DailyStats { get; } = new();
}

internal sealed class FolderSnapshotDto
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? ParentId { get; set; }
    public int Order { get; set; }
}

/// <summary>RetentionScore and SchedulingAlgorithm are written for builds that predate the relational store.</summary>
internal sealed class DeckSnapshotDto
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? FolderId { get; set; }
    public string? Description { get; set; }
    public string[]? Tags { get; set; }
    public DateTimeOffset? LastStudied { get; set; }
    public int RetentionScore { get; set; }
    public List<CardSnapshotDto>? Cards { get; set; }
    public int SchedulingAlgorithm { get; set; }

    /// <summary>Null in a package written before presets travelled so import falls back to the standard preset.</summary>
    public string? PresetId { get; set; }

    public string? Icon { get; set; }
    public int SortOrder { get; set; }
    public DateTimeOffset? CreatedAt { get; set; }
    public DateTimeOffset? UpdatedAt { get; set; }
}

internal sealed class CardSnapshotDto
{
    public string Id { get; set; } = string.Empty;
    public string DeckId { get; set; } = string.Empty;
    public string? Front { get; set; }
    public string? Back { get; set; }
    public int Type { get; set; }
    public string[]? Tags { get; set; }
    public DateTimeOffset DueDate { get; set; }
    public double? Stability { get; set; }
    public double? Difficulty { get; set; }
    public double? Retrievability { get; set; }
    public SourceSnapshotDto? SourceInfo { get; set; }
    public IReadOnlyList<Block>? FrontBlocks { get; set; }
    public IReadOnlyList<Block>? BackBlocks { get; set; }
    public int? ReviewCount { get; set; }
    public int? LapseCount { get; set; }
    public int? LeitnerBox { get; set; }
    public DateTimeOffset? LastReviewedAt { get; set; }
    public int? FsrsState { get; set; }
    public List<AttachmentSnapshotDto>? Attachments { get; set; }
    public int? State { get; set; }
    public bool? IsFlagged { get; set; }

    /// <summary>Without this and LayoutKey a cloze card restores as a freeform card.</summary>
    public string? FactId { get; set; }

    public string? LayoutKey { get; set; }

    /// <summary>Zero in an older package.</summary>
    public int? LearningStepIndex { get; set; }

    public DateTimeOffset? BuriedUntil { get; set; }

    /// <summary>The Uid of the review this schedule last moved for. Absent from an older package.</summary>
    public string? LastReviewUid { get; set; }

    public DateTimeOffset? CreatedAt { get; set; }
    public DateTimeOffset? UpdatedAt { get; set; }
}

/// <summary>The file name is the entry the bytes travel under and never a machine-specific path.</summary>
internal sealed class AttachmentSnapshotDto
{
    public string Id { get; set; } = string.Empty;
    public string Side { get; set; } = string.Empty;
    public string FileName { get; set; } = string.Empty;
    public string? DisplayName { get; set; }
    public long SizeBytes { get; set; }
    public string? Caption { get; set; }
}

internal sealed class SourceSnapshotDto
{
    public string? SourceType { get; set; }
    public string? SourceId { get; set; }
    public string? DisplayLabel { get; set; }
}

internal sealed class PresetSnapshotDto
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public int NewPerDay { get; set; }
    public int MaxReviewsPerDay { get; set; }
    public int Algorithm { get; set; }
    public double DesiredRetention { get; set; }
    public int[]? LearningSteps { get; set; }
    public int[]? RelearnSteps { get; set; }
    public bool ShuffleOrder { get; set; }
    public bool BuryRelated { get; set; }
    public int AutoReveal { get; set; }
    public double[]? Weights { get; set; }
    public int NextDayStartsAtHour { get; set; }
    public int LeechThreshold { get; set; }
    public int LeechAction { get; set; }
    public DateTimeOffset? CreatedAt { get; set; }
    public DateTimeOffset? UpdatedAt { get; set; }
}

internal sealed class CardTypeSnapshotDto
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public bool IsBuiltIn { get; set; }
    public List<FieldSnapshotDto>? Fields { get; set; }
    public string SortFieldId { get; set; } = string.Empty;
    public List<LayoutSnapshotDto>? Layouts { get; set; }
    public string? Generator { get; set; }
    public string? GenerateFrom { get; set; }
    public DateTimeOffset? CreatedAt { get; set; }
    public DateTimeOffset? UpdatedAt { get; set; }
}

internal sealed class FieldSnapshotDto
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? Hint { get; set; }
}

internal sealed class LayoutSnapshotDto
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Front { get; set; } = string.Empty;
    public string Back { get; set; } = string.Empty;
    public string? Requires { get; set; }
}

internal sealed class FactSnapshotDto
{
    public string Id { get; set; } = string.Empty;
    public string DeckId { get; set; } = string.Empty;
    public string TypeId { get; set; } = string.Empty;
    public Dictionary<string, string>? Values { get; set; }
    public Dictionary<string, List<AttachmentSnapshotDto>>? Media { get; set; }
    public string[]? Tags { get; set; }
    public bool IsFlagged { get; set; }
    public SourceSnapshotDto? SourceInfo { get; set; }
    public DateTimeOffset? CreatedAt { get; set; }
    public DateTimeOffset? UpdatedAt { get; set; }
}

internal sealed class ReviewSnapshotDto
{
    public long Id { get; set; }
    public string CardId { get; set; } = string.Empty;
    public string DeckId { get; set; } = string.Empty;
    public string SessionId { get; set; } = string.Empty;
    public int Grade { get; set; }
    public DateTimeOffset ReviewedAt { get; set; }
    public double ElapsedDays { get; set; }
    public double ScheduledDays { get; set; }
    public double? StabilityAfter { get; set; }
    public double? DifficultyAfter { get; set; }
    public int? StateBefore { get; set; }
    public int StateAfter { get; set; }

    /// <summary>Zero means answered here as every review in an older package was.</summary>
    public int Origin { get; set; }

    /// <summary>The review's id across devices. Absent from a package written before it existed.</summary>
    public string? Uid { get; set; }

    /// <summary>The settings row this review ran under. Absent where it was never recorded.</summary>
    public string? ParamsId { get; set; }

    public string? TzId { get; set; }

    public int? TzOffsetMinutes { get; set; }

    public int? StepIndexAfter { get; set; }

    public DateTimeOffset? DueAfter { get; set; }
}

/// <summary>One set of scheduling settings as canonical text with the hash that is its id.</summary>
internal sealed class SchedulingSettingsSnapshotDto
{
    public string Id { get; set; } = string.Empty;
    public string Json { get; set; } = string.Empty;
}

internal sealed class DailyStatSnapshotDto
{
    public string DeckId { get; set; } = string.Empty;
    public string Date { get; set; } = string.Empty;
    public int NewIntroduced { get; set; }
    public int ReviewsDone { get; set; }
}
