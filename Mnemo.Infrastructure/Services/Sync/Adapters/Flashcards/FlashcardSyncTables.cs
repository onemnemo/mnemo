using Mnemo.Infrastructure.Services.Flashcards.Trash;
using static Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards.SyncColumn;

namespace Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;

/// <summary>The entity kinds the flashcard adapters sync.</summary>
public static class FlashcardSyncKinds
{
    public const string Preset = "flashcard-preset";
    public const string CardType = "flashcard-card-type";
    public const string Deck = "flashcard-deck";
    public const string Fact = "flashcard-fact";
    public const string Card = "flashcard-card";
    public const string Schedule = "flashcard-schedule";
    public const string ReviewDay = "flashcard-review-day";

    /// <summary>Every kind but review days. These are cheap enough to read whole after any flashcard write.</summary>
    public static readonly IReadOnlyList<string> Rows = new[] { Preset, CardType, Deck, Fact, Card, Schedule };
}

/// <summary>The table specs with parents before children. The tiers give the engine the same order.</summary>
internal static class FlashcardSyncTables
{
    private static readonly string[] TrashOnly = { "TrashId" };

    public static readonly FlashcardTableSpec Presets = new()
    {
        Kind = FlashcardSyncKinds.Preset,
        Tier = 30,
        Table = "FlashcardPresets",
        Columns = new[]
        {
            Text("Name"), Int("NewPerDay"), Int("MaxReviewsPerDay"), Int("Algorithm"), Real("DesiredRetention"),
            Text("LearningStepsJson"), Text("RelearnStepsJson"), Int("ShuffleOrder"), Int("BuryRelated"),
            Text("AutoReveal"), Text("WeightsJson"), Text("CreatedAt"), Text("UpdatedAt"),
            Int("NextDayStartsAtHour"), Int("LeechThreshold"), Int("LeechAction"), ExtraJson,
        },
        Live = _ => "1 = 1",
        Delete = FlashcardDeleteRule.Remove,
        KeepWhen = "EXISTS (SELECT 1 FROM FlashcardDecks WHERE PresetId = $id)",
    };

    public static readonly FlashcardTableSpec CardTypes = new()
    {
        Kind = FlashcardSyncKinds.CardType,
        Tier = 31,
        Table = "FlashcardCardTypes",
        Columns = new[]
        {
            Text("Name"), Int("IsBuiltIn"), Text("FieldsJson"), Text("SortFieldId"), Text("LayoutsJson"),
            Text("Generator"), Text("GenerateFrom"), Text("CreatedAt"), Text("UpdatedAt"), ExtraJson,
        },
        Live = _ => "1 = 1",
        Delete = FlashcardDeleteRule.Remove,
        KeepWhen = "EXISTS (SELECT 1 FROM FlashcardCardTypes WHERE Id = $id AND IsBuiltIn <> 0)",
    };

    public static readonly FlashcardTableSpec Decks = new()
    {
        Kind = FlashcardSyncKinds.Deck,
        Tier = 33,
        Table = "FlashcardDecks",
        Columns = new[]
        {
            Text("FolderId"), Text("PresetId"), Text("Name"), Text("Description"), Text("TagsJson"), Int("SortOrder"),
            Text("LastStudied"), Text("Icon"), Text("CreatedAt"), Text("UpdatedAt"), ExtraJson,
        },
        LocalOnly = TrashOnly,
        Parents = new[]
        {
            new FlashcardParentRef("PresetId", Presets, Required: true),
        },
        Live = a => $"{a}.TrashId IS NULL",
        Delete = FlashcardDeleteRule.Trash,
        TrashKind = FlashcardDeckTrashSource.TrashKind,
    };

    public static readonly FlashcardTableSpec Facts = new()
    {
        Kind = FlashcardSyncKinds.Fact,
        Tier = 34,
        Table = "FlashcardFacts",
        Columns = new[]
        {
            Text("DeckId"), Text("TypeId"), Text("ValuesJson"), Text("MediaJson"), Text("TagsJson"), Int("IsFlagged"),
            Text("SourceType"), Text("SourceId"), Text("SourceLabel"), Text("CreatedAt"), Text("UpdatedAt"), ExtraJson,
        },
        LocalOnly = TrashOnly,
        Parents = new[] { new FlashcardParentRef("DeckId", Decks, Required: true) },
        Live = a => $"{a}.TrashId IS NULL AND EXISTS (SELECT 1 FROM FlashcardDecks fd WHERE fd.Id = {a}.DeckId AND fd.TrashId IS NULL)",
        Delete = FlashcardDeleteRule.Trash,
        TrashKind = FlashcardFactTrashSource.TrashKind,
        Merge = FlashcardFactMerge.Merge,
    };

    public static readonly FlashcardTableSpec Cards = new()
    {
        Kind = FlashcardSyncKinds.Card,
        Tier = 35,
        Table = "FlashcardCards",
        Columns = new[]
        {
            Text("DeckId"), Int("Type"), Text("Front"), Text("Back"), Text("FrontRich"), Text("BackRich"), Text("TagsJson"),
            Int("State"), Int("IsFlagged"), Text("AttachmentsJson"), Text("SourceType"), Text("SourceId"), Text("SourceLabel"),
            Text("CreatedAt"), Text("UpdatedAt"), Text("FactId"), Text("LayoutKey"), ExtraJson,
        },
        LocalOnly = new[] { "TrashId", "SweptTrashId", "SweptMaskJson" },
        Parents = new[]
        {
            new FlashcardParentRef("DeckId", Decks, Required: true),
            new FlashcardParentRef("FactId", Facts, Required: false),
        },
        UniqueTogether = new[] { "FactId", "LayoutKey" },
        Live = a => $"{a}.TrashId IS NULL"
            + $" AND EXISTS (SELECT 1 FROM FlashcardDecks cd WHERE cd.Id = {a}.DeckId AND cd.TrashId IS NULL)"
            + $" AND ({a}.FactId IS NULL OR EXISTS (SELECT 1 FROM FlashcardFacts cf WHERE cf.Id = {a}.FactId AND {Facts.Live("cf")}))",
        Delete = FlashcardDeleteRule.Trash,
        TrashKind = FlashcardCardTrashSource.TrashKind,
    };

    public static readonly FlashcardTableSpec Schedules = new()
    {
        Kind = FlashcardSyncKinds.Schedule,
        Tier = 36,
        Table = "FlashcardScheduling",
        IdColumn = "CardId",
        IdProperty = null,
        Columns = new[]
        {
            Text("DueDate"), Real("Stability"), Real("Difficulty"), Int("Reps"), Int("Lapses"), Int("FsrsState"),
            Int("LearningStepIndex"), Text("LastReviewedAt"), Text("BuriedUntil"), Text("LastReviewUid"), ExtraJson,
        },
        Parents = new[] { new FlashcardParentRef("CardId", Cards, Required: true) },
        Live = a => $"EXISTS (SELECT 1 FROM FlashcardCards sc WHERE sc.Id = {a}.CardId AND {Cards.Live("sc")})",
        Delete = FlashcardDeleteRule.Ignore,
        DirectDeletes = false,
        Merge = FlashcardScheduleMerge.Merge,
    };

    public static IReadOnlyList<FlashcardTableSpec> All { get; } = new[] { Presets, CardTypes, Decks, Facts, Cards, Schedules };
}
