using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Services.Trash;

namespace Mnemo.Infrastructure.Services.Flashcards.Trash;

internal static class FlashcardTrashCascade
{
    public static async Task DetachHeldCardsAsync(
        SqliteConnection writer,
        SqliteTransaction tx,
        IReadOnlyList<string> factIds,
        CancellationToken cancellationToken)
    {
        if (factIds.Count == 0)
            return;

        for (var offset = 0; offset < factIds.Count; offset += TrashSql.ChunkSize)
        {
            var take = Math.Min(TrashSql.ChunkSize, factIds.Count - offset);
            await using var cmd = writer.CreateCommand();
            cmd.Transaction = tx;

            var names = new List<string>(take);
            for (var i = 0; i < take; i++)
            {
                var name = $"$f{i}";
                names.Add(name);
                cmd.Parameters.AddWithValue(name, factIds[offset + i]);
            }

            // An id whose row the trash holds survives the delete. Its cards must stay attached.
            cmd.CommandText =
                "UPDATE FlashcardCards SET FactId = NULL, LayoutKey = NULL " +
                "WHERE TrashId IS NOT NULL " +
                $" AND FactId IN ({string.Join(", ", names)})" +
                "  AND EXISTS (SELECT 1 FROM FlashcardFacts f WHERE f.Id = FlashcardCards.FactId AND f.TrashId IS NULL);";
            await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        }
    }

    /// <summary>Cards must name a deck. They cannot survive the delete.</summary>
    public static async Task DestroyHeldCardsInDeckAsync(
        SqliteConnection writer,
        SqliteTransaction tx,
        string deckId,
        ILoggerService? logger,
        CancellationToken cancellationToken)
    {
        var paths = new HashSet<string>(FlashcardAssetPaths.Comparer);
        var lost = 0;

        await using (var read = writer.CreateCommand())
        {
            read.Transaction = tx;
            read.CommandText =
                "SELECT Id, AttachmentsJson FROM FlashcardCards WHERE DeckId = $deck AND TrashId IS NOT NULL;";
            read.Parameters.AddWithValue("$deck", deckId);
            await using var reader = await read.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
            while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            {
                lost++;
                var id = reader.GetString(0);
                foreach (var attachment in FlashcardSqlMap.ReadAttachments(
                    reader.IsDBNull(1) ? null : reader.GetString(1), logger, $"card {id}"))
                {
                    FlashcardAssetPaths.Add(paths, attachment.FilePath);
                }
            }
        }

        if (lost == 0)
            return;

        await using (var delete = writer.CreateCommand())
        {
            delete.Transaction = tx;
            delete.CommandText = "DELETE FROM FlashcardCards WHERE DeckId = $deck AND TrashId IS NOT NULL;";
            delete.Parameters.AddWithValue("$deck", deckId);
            await delete.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        }

        await AssetCleanupQueue.EnqueueAsync(
            writer,
            tx,
            FlashcardAssetReferences.AssetOwner,
            paths,
            DateTimeOffset.UtcNow,
            cancellationToken).ConfigureAwait(false);

        logger?.Warning(
            "Flashcards",
            $"Deleting deck {deckId} destroyed {lost} card(s) waiting in the trash, because a card cannot exist without a deck.");
    }
}
