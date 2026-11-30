namespace Mnemo.Core.Models.Flashcards;

/// <summary>Editing a fact regenerates its cards.</summary>
/// <param name="TypeId">Falls back to basic when the type was deleted.</param>
public sealed record FlashcardFact(
    string Id,
    string DeckId,
    string TypeId,
    IReadOnlyDictionary<string, string> Values,
    IReadOnlyDictionary<string, IReadOnlyList<FlashcardAttachment>> Media,
    IReadOnlyList<string> Tags,
    bool IsFlagged,
    FlashcardSourceInfo? SourceInfo = null,
    DateTimeOffset CreatedAt = default,
    DateTimeOffset UpdatedAt = default)
{
    /// <summary>
    /// The key in a fact's extra data that holds, per field id, the text another device wrote into
    /// that field at the same time. The field holds the newer edit.
    /// </summary>
    public const string SyncConflictsKey = "syncConflicts";

    public string Value(string fieldId) =>
        Values.TryGetValue(fieldId, out var value) ? value : string.Empty;

    public IReadOnlyList<FlashcardAttachment> MediaOn(string fieldId) =>
        Media.TryGetValue(fieldId, out var items) ? items : [];
}
