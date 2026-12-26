using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Services.Trash;
using Mnemo.Infrastructure.Storage;

namespace Mnemo.Infrastructure.Services.Flashcards.Trash;

/// <summary>A fact with a live card elsewhere moves in with its oldest card. Nothing points at a trashed deck.</summary>
internal static class FlashcardTrashContents
{
    private const string HeldDecks = "SELECT Id FROM FlashcardDecks WHERE TrashId = $entry";

    /// <summary>Safe to run twice. Each statement only touches rows nothing has taken yet.</summary>
    public static async Task CaptureAsync(
        SqliteConnection writer,
        SqliteTransaction tx,
        string entryId,
        CancellationToken cancellationToken)
    {
        await TrashSql.ExecuteForEntryAsync(
            writer,
            tx,
            $"""
            UPDATE FlashcardCards SET TrashId = $entry
            WHERE TrashId IS NULL AND DeckId IN ({HeldDecks});
            """,
            entryId,
            cancellationToken).ConfigureAwait(false);

        // Material goes with its held cards unless a live card still uses it. This holds even when the material
        // names another deck. Held cards are read as one list because a correlated EXISTS made SQLite walk every
        // held card for each fact.
        await TrashSql.ExecuteForEntryAsync(
            writer,
            tx,
            $"""
            UPDATE FlashcardFacts SET TrashId = $entry
            WHERE TrashId IS NULL
              AND (DeckId IN ({HeldDecks})
                   OR Id IN (SELECT FactId FROM FlashcardCards WHERE TrashId = $entry))
              AND NOT EXISTS (
                  SELECT 1 FROM FlashcardCards c WHERE c.FactId = FlashcardFacts.Id AND c.TrashId IS NULL);
            """,
            entryId,
            cancellationToken).ConfigureAwait(false);

        // The move is recorded first so a restore can read it.
        await TrashSql.ExecuteForEntryAsync(
            writer,
            tx,
            $"""
            INSERT INTO FlashcardTrashFactHomes (TrashId, FactId, OriginalDeckId, ReplacementDeckId)
            SELECT $entry, f.Id, f.DeckId,
                   (SELECT c.DeckId FROM FlashcardCards c
                    WHERE c.FactId = f.Id AND c.TrashId IS NULL
                    ORDER BY c.CreatedAt, c.Id LIMIT 1)
            FROM FlashcardFacts f
            WHERE f.TrashId IS NULL
              AND f.DeckId IN ({HeldDecks})
              AND EXISTS (SELECT 1 FROM FlashcardCards c WHERE c.FactId = f.Id AND c.TrashId IS NULL)
            ON CONFLICT(TrashId, FactId) DO NOTHING;
            """,
            entryId,
            cancellationToken).ConfigureAwait(false);

        await TrashSql.ExecuteForEntryAsync(
            writer,
            tx,
            """
            UPDATE FlashcardFacts SET DeckId = (
                SELECT h.ReplacementDeckId FROM FlashcardTrashFactHomes h
                WHERE h.TrashId = $entry AND h.FactId = FlashcardFacts.Id)
            WHERE TrashId IS NULL
              AND Id IN (SELECT FactId FROM FlashcardTrashFactHomes WHERE TrashId = $entry);
            """,
            entryId,
            cancellationToken).ConfigureAwait(false);
    }

    // A standalone material entry is anchored by the fact itself. Reclaiming it would orphan
    // the entry and cause reconciliation to release its other cards.
    public static async Task<bool> HeldByIndependentFactAsync(
        SqliteConnection writer, SqliteTransaction tx, string entryId, CancellationToken cancellationToken)
    {
        if (!await SqliteCommands.TableExistsAsync(writer, tx, "FlashcardDecks", cancellationToken).ConfigureAwait(false))
            return false;

        return await TrashSql.CountForEntryAsync(writer, tx, """
            SELECT EXISTS (
                SELECT 1 FROM FlashcardCards c JOIN FlashcardFacts f ON f.Id = c.FactId
                WHERE c.TrashId = $entry AND f.TrashId IS NOT NULL AND f.TrashId <> $entry
                  AND NOT EXISTS (SELECT 1 FROM FlashcardDecks d WHERE d.TrashId = f.TrashId));
            """, entryId, cancellationToken).ConfigureAwait(false) != 0;
    }

    /// <summary>A move is only undone while the material still sits in the deck the move set.</summary>
    public static async Task RestoreAsync(
        SqliteConnection writer,
        SqliteTransaction tx,
        string entryId,
        CancellationToken cancellationToken)
    {
        await TrashSql.ExecuteForEntryAsync(
            writer,
            tx,
            """
            UPDATE FlashcardFacts SET DeckId = (
                SELECT h.OriginalDeckId FROM FlashcardTrashFactHomes h
                WHERE h.TrashId = $entry AND h.FactId = FlashcardFacts.Id)
            WHERE EXISTS (
                SELECT 1 FROM FlashcardTrashFactHomes h
                WHERE h.TrashId = $entry
                  AND h.FactId = FlashcardFacts.Id
                  AND h.ReplacementDeckId = FlashcardFacts.DeckId);
            """,
            entryId,
            cancellationToken).ConfigureAwait(false);

        await ForgetMovesAsync(writer, tx, entryId, cancellationToken).ConfigureAwait(false);

        await ReclaimFactsAsync(writer, tx, entryId, cancellationToken).ConfigureAwait(false);
        var entries = new[] { entryId };
        await TrashSql.ClearMarksAsync(writer, tx, "FlashcardCards", entries, cancellationToken).ConfigureAwait(false);
        await TrashSql.ClearMarksAsync(writer, tx, "FlashcardFacts", entries, cancellationToken).ConfigureAwait(false);
        await TrashSql.ClearMarksAsync(writer, tx, "FlashcardDecks", entries, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>
    /// The last deck put in the trash took the shared fact. Restoring a sibling from another entry makes
    /// that fact live again. Purge also checks for siblings that were restored by an earlier version.
    /// </summary>
    public static async Task ReclaimFactsAsync(
        SqliteConnection writer, SqliteTransaction tx, string entryId, CancellationToken cancellationToken, bool purging = false)
    {
        var facts = purging
            ? "f.TrashId = $entry"
            : "f.TrashId IS NOT NULL AND f.TrashId <> $entry AND f.Id IN (SELECT FactId FROM FlashcardCards WHERE TrashId = $entry)";
        var cards = purging ? "c.TrashId IS NULL" : "c.TrashId = $entry";
        var held = purging ? "d.TrashId IS NOT NULL" : "d.TrashId IS NOT NULL AND d.TrashId <> $entry";

        await TrashSql.ExecuteForEntryAsync(writer, tx, $"""
            INSERT INTO FlashcardTrashFactHomes (TrashId, FactId, OriginalDeckId, ReplacementDeckId)
            SELECT d.TrashId, f.Id, d.Id,
                   (SELECT c.DeckId FROM FlashcardCards c WHERE c.FactId = f.Id AND {cards}
                    ORDER BY c.CreatedAt, c.Id LIMIT 1)
            FROM FlashcardFacts f JOIN FlashcardDecks d ON d.Id = f.DeckId
            WHERE {facts} AND {held}
              AND EXISTS (SELECT 1 FROM FlashcardCards c WHERE c.FactId = f.Id AND {cards})
            ON CONFLICT(TrashId, FactId) DO UPDATE SET ReplacementDeckId = excluded.ReplacementDeckId;

            UPDATE FlashcardFacts AS f SET TrashId = NULL, DeckId = COALESCE((
                SELECT h.ReplacementDeckId FROM FlashcardTrashFactHomes h
                JOIN FlashcardDecks d ON d.TrashId = h.TrashId AND d.Id = h.OriginalDeckId
                WHERE h.FactId = f.Id AND d.Id = f.DeckId AND {held}), f.DeckId)
            WHERE {facts}
              AND EXISTS (SELECT 1 FROM FlashcardCards c WHERE c.FactId = f.Id AND {cards});
            """, entryId, cancellationToken).ConfigureAwait(false);
    }

    public static async Task<List<string>> BlockingEntryIdsAsync(
        SqliteConnection writer,
        SqliteTransaction tx,
        string entryId,
        CancellationToken cancellationToken)
    {
        await using var cmd = writer.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = $"""
            SELECT DISTINCT c.TrashId FROM FlashcardCards c
            WHERE c.TrashId IS NOT NULL AND c.TrashId <> $entry
              AND (c.DeckId IN ({HeldDecks})
                   OR c.FactId IN (SELECT Id FROM FlashcardFacts WHERE TrashId = $entry));
            """;
        cmd.Parameters.AddWithValue("$entry", entryId);
        return await TrashSql.ReadStringsAsync(cmd, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>Cards are deleted by their mark and not by a cascade. Only a delete trigger keeps the search index current.</summary>
    public static async Task DestroyAsync(
        SqliteConnection writer,
        SqliteTransaction tx,
        string entryId,
        ILoggerService? logger,
        CancellationToken cancellationToken)
    {
        await ReclaimFactsAsync(writer, tx, entryId, cancellationToken, purging: true).ConfigureAwait(false);
        var paths = await CollectPathsAsync(writer, tx, entryId, logger, cancellationToken).ConfigureAwait(false);

        await TrashSql.ExecuteForEntryAsync(
            writer, tx, "DELETE FROM FlashcardCards WHERE TrashId = $entry;", entryId, cancellationToken).ConfigureAwait(false);
        await TrashSql.ExecuteForEntryAsync(
            writer, tx, "DELETE FROM FlashcardFacts WHERE TrashId = $entry;", entryId, cancellationToken).ConfigureAwait(false);

        await ForgetMovesAsync(writer, tx, entryId, cancellationToken).ConfigureAwait(false);

        await AssetCleanupQueue.EnqueueAsync(
            writer,
            tx,
            FlashcardAssetReferences.AssetOwner,
            paths,
            DateTimeOffset.UtcNow,
            cancellationToken).ConfigureAwait(false);
    }

    public static Task<int> HeldCardCountAsync(
        SqliteConnection writer,
        SqliteTransaction? tx,
        string entryId,
        CancellationToken cancellationToken) =>
        TrashSql.CountForEntryAsync(
            writer, tx, "SELECT COUNT(*) FROM FlashcardCards WHERE TrashId = $entry;", entryId, cancellationToken);

    /// <summary>The cleanup pass deletes a file only when nothing else names it. Extra paths are safe.</summary>
    public static async Task<HashSet<string>> CollectPathsAsync(
        SqliteConnection writer,
        SqliteTransaction tx,
        string entryId,
        ILoggerService? logger,
        CancellationToken cancellationToken)
    {
        var paths = new HashSet<string>(FlashcardAssetPaths.Comparer);

        await using (var cards = writer.CreateCommand())
        {
            cards.Transaction = tx;
            cards.CommandText = "SELECT Id, AttachmentsJson FROM FlashcardCards WHERE TrashId = $entry;";
            cards.Parameters.AddWithValue("$entry", entryId);

            await using var reader = await cards.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
            while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            {
                var id = reader.GetString(0);
                foreach (var attachment in FlashcardSqlMap.ReadAttachments(
                    reader.IsDBNull(1) ? null : reader.GetString(1), logger, $"card {id}"))
                {
                    FlashcardAssetPaths.Add(paths, attachment.FilePath);
                }
            }
        }

        await using (var facts = writer.CreateCommand())
        {
            facts.Transaction = tx;
            facts.CommandText = "SELECT Id, MediaJson FROM FlashcardFacts WHERE TrashId = $entry;";
            facts.Parameters.AddWithValue("$entry", entryId);

            await using var reader = await facts.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
            while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            {
                var id = reader.GetString(0);
                var media = FlashcardFactSqlMap.ReadMedia(
                    reader.IsDBNull(1) ? null : reader.GetString(1), logger, $"fact {id}");
                foreach (var group in media.Values)
                {
                    foreach (var attachment in group)
                        FlashcardAssetPaths.Add(paths, attachment.FilePath);
                }
            }
        }

        return paths;
    }

    public static Task ForgetMovesAsync(
        SqliteConnection writer,
        SqliteTransaction tx,
        string entryId,
        CancellationToken cancellationToken) =>
        TrashSql.ExecuteForEntryAsync(
            writer, tx, "DELETE FROM FlashcardTrashFactHomes WHERE TrashId = $entry;", entryId, cancellationToken);
}
