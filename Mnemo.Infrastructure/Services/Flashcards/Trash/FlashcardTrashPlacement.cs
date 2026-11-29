using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Trash;

namespace Mnemo.Infrastructure.Services.Flashcards.Trash;

internal readonly record struct FlashcardTrashPlacementResult(
    TrashRestore? Restore,
    string? MoveToId,
    string? DeckId,
    string? DeckName);

/// <summary>Neither can sit at a root. A card belongs to a deck and material is filed under one.</summary>
internal static class FlashcardTrashPlacement
{
    public static async Task<FlashcardTrashPlacementResult> ResolveAsync(
        SqliteConnection writer,
        SqliteTransaction tx,
        string table,
        string entryId,
        TrashRestoreTarget? target,
        CancellationToken cancellationToken)
    {
        string? liveDeckId;
        string? liveDeckName;
        bool deckHeld;

        await using (var read = writer.CreateCommand())
        {
            read.Transaction = tx;
            read.CommandText = $"""
                SELECT live.Id, live.Name, held.Id FROM {table} item
                LEFT JOIN FlashcardDecks live ON live.Id = item.DeckId AND live.TrashId IS NULL
                LEFT JOIN FlashcardDecks held ON held.Id = item.DeckId AND held.TrashId IS NOT NULL
                WHERE item.TrashId = $entry LIMIT 1;
                """;
            read.Parameters.AddWithValue("$entry", entryId);

            await using var reader = await read.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
            if (!await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
                return new FlashcardTrashPlacementResult(new TrashRestore(TrashRestoreOutcome.Missing), null, null, null);

            liveDeckId = reader.IsDBNull(0) ? null : reader.GetString(0);
            liveDeckName = reader.IsDBNull(1) ? null : reader.GetString(1);
            deckHeld = !reader.IsDBNull(2);
        }

        if (target is not null)
        {
            var chosen = await ReadLiveDeckNameAsync(writer, tx, target.ContainerId, cancellationToken).ConfigureAwait(false);
            return chosen is null
                ? new FlashcardTrashPlacementResult(new TrashRestore(TrashRestoreOutcome.DestinationRequired), null, null, null)
                : new FlashcardTrashPlacementResult(null, target.ContainerId, target.ContainerId, chosen);
        }

        if (liveDeckId is not null)
            return new FlashcardTrashPlacementResult(null, null, liveDeckId, liveDeckName);

        // Restoring into a held deck would hide the card. The item waits.
        return deckHeld
            ? new FlashcardTrashPlacementResult(new TrashRestore(TrashRestoreOutcome.BlockedByContainer), null, null, null)
            : new FlashcardTrashPlacementResult(new TrashRestore(TrashRestoreOutcome.DestinationRequired), null, null, null);
    }

    private static async Task<string?> ReadLiveDeckNameAsync(
        SqliteConnection writer,
        SqliteTransaction tx,
        string deckId,
        CancellationToken cancellationToken)
    {
        await using var cmd = writer.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "SELECT Name FROM FlashcardDecks WHERE Id = $id AND TrashId IS NULL LIMIT 1;";
        cmd.Parameters.AddWithValue("$id", deckId);
        return await cmd.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false) as string;
    }
}
