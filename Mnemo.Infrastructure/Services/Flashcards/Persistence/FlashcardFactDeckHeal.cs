using System.Threading.Tasks;

namespace Mnemo.Infrastructure.Services.Flashcards.Persistence;

/// <summary>Material naming a deck the trash holds is left alone.</summary>
internal static class FlashcardFactDeckHeal
{
    public static async Task ApplyAsync(FlashcardMigrationContext context)
    {
        await using var cmd = context.CreateCommand();
        cmd.CommandText = """
            UPDATE FlashcardFacts
            SET DeckId = (
                SELECT c.DeckId FROM FlashcardCards c
                WHERE c.FactId = FlashcardFacts.Id
                ORDER BY (c.TrashId IS NULL) DESC, c.CreatedAt, c.Id
                LIMIT 1)
            WHERE NOT EXISTS (SELECT 1 FROM FlashcardDecks d WHERE d.Id = FlashcardFacts.DeckId)
              AND EXISTS (SELECT 1 FROM FlashcardCards c WHERE c.FactId = FlashcardFacts.Id);
            """;
        await cmd.ExecuteNonQueryAsync(context.CancellationToken).ConfigureAwait(false);
    }
}
