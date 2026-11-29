namespace Mnemo.Core.Models.Flashcards;

/// <summary>Stored as a number. New members go at the end. Imported answers count toward retention and train the scheduler.</summary>
public enum FlashcardReviewOrigin
{
    Studied = 0,

    Imported = 1,
}

public static class FlashcardImportedReviews
{
    public const string SessionPrefix = "imported-";

    public static string NewSessionId() => SessionPrefix + Guid.NewGuid().ToString("N");

    public static bool IsImportedSession(string? sessionId) =>
        sessionId is not null && sessionId.StartsWith(SessionPrefix, StringComparison.Ordinal);
}
