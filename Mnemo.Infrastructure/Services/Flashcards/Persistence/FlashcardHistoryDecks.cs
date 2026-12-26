using System.Text.Json;
using Microsoft.Data.Sqlite;

namespace Mnemo.Infrastructure.Services.Flashcards.Persistence;

internal static class FlashcardHistoryDecks
{
    /// <summary>Decks outside the selection with history belonging to cards in it.</summary>
    public static async Task<IReadOnlyList<string>> MissingAsync(
        SqliteConnection conn, IReadOnlySet<string> decks, IReadOnlyCollection<string> cards, CancellationToken cancellationToken)
    {
        if (cards.Count == 0)
            return [];

        await using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            WITH selected AS (SELECT value FROM json_each($cards))
            SELECT DISTINCT DeckId FROM FlashcardReviews WHERE CardId IN selected
            UNION
            SELECT DISTINCT DeckId FROM FlashcardReviewEvents WHERE CardId IN selected
            EXCEPT
            SELECT value FROM json_each($decks);
            """;
        cmd.Parameters.AddWithValue("$cards", JsonSerializer.Serialize(cards));
        cmd.Parameters.AddWithValue("$decks", JsonSerializer.Serialize(decks));
        var ids = new List<string>();
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            ids.Add(reader.GetString(0));
        return ids;
    }
}
