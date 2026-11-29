namespace Mnemo.Core.Models.Statistics;

/// <summary>Extensions use the ext. prefix to avoid collisions with first-party namespaces.</summary>
public static class StatisticsNamespaces
{
    public const string Flashcards = "flashcards";
    public const string Notes = "notes";

    /// <summary>Daily keys are yyyy-MM-dd in UTC.</summary>
    public const string App = "app";

    public const string ExtensionPrefix = "ext.";
}

public static class FlashcardStatKinds
{
    /// <summary>Keyed by yyyy-MM-dd in UTC.</summary>
    public const string DailySummary = "daily.summary";

    /// <summary>Keyed by deck:{deckId}.</summary>
    public const string DeckSummary = "deck.summary";

    /// <summary>Keyed by session:{startedAtTicks}:{deckId}.</summary>
    public const string SessionLog = "session.log";

    /// <summary>Key is "all".</summary>
    public const string LifetimeTotals = "totals";
}

public static class NoteStatKinds
{
    public const string DailySummary = "daily.summary";
    public const string LifetimeTotals = "totals";
}

public static class AppStatKinds
{
    public const string DailySummary = "daily.summary";
    public const string LifetimeTotals = "totals";
}
