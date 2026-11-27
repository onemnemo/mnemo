using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Infrastructure.Storage;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Library;
using Mnemo.Infrastructure.Services.Trash;

namespace Mnemo.Infrastructure.Services.Flashcards.Trash;

/// <summary>
/// The deck side of a folder entry, run by the library's trash source on its own transaction. Decks
/// filed in a folder the entry holds are taken with their cards and material, and every schedule and
/// review is kept.
/// </summary>
internal static class FlashcardFolderTrash
{
    /// <summary>How many live decks are filed in the live subtree under <paramref name="rootId"/>.</summary>
    public static async Task<int> CountLiveDecksInAsync(
        SqliteConnection writer, SqliteTransaction? tx, string rootId, CancellationToken cancellationToken)
    {
        if (!await SqliteCommands.TableExistsAsync(writer, tx, "FlashcardDecks", cancellationToken).ConfigureAwait(false))
            return 0;

        await using var cmd = writer.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = $"""
            {LibraryFolderSql.LiveSubtreeSql}
            SELECT COUNT(*) FROM FlashcardDecks WHERE TrashId IS NULL AND FolderId IN (SELECT Id FROM Subtree);
            """;
        cmd.Parameters.AddWithValue("$id", rootId);
        return System.Convert.ToInt32(await cmd.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false) ?? 0);
    }

    /// <summary>Takes every live deck filed in a folder the entry holds, and returns how many decks the entry holds.</summary>
    public static async Task<int> HoldDecksAsync(
        SqliteConnection writer, SqliteTransaction tx, string entryId, CancellationToken cancellationToken)
    {
        if (!await SqliteCommands.TableExistsAsync(writer, tx, "FlashcardDecks", cancellationToken).ConfigureAwait(false))
            return 0;

        await TrashSql.ExecuteForEntryAsync(
            writer,
            tx,
            """
            UPDATE FlashcardDecks SET TrashId = $entry
            WHERE TrashId IS NULL
              AND FolderId IN (SELECT Id FROM LibraryFolders WHERE TrashId = $entry);
            """,
            entryId,
            cancellationToken).ConfigureAwait(false);

        await FlashcardTrashContents.CaptureAsync(writer, tx, entryId, cancellationToken).ConfigureAwait(false);

        return await TrashSql.CountForEntryAsync(
            writer, tx, "SELECT COUNT(*) FROM FlashcardDecks WHERE TrashId = $entry;", entryId, cancellationToken)
            .ConfigureAwait(false);
    }

    public static async Task RestoreDecksAsync(
        SqliteConnection writer, SqliteTransaction tx, string entryId, CancellationToken cancellationToken)
    {
        if (await SqliteCommands.TableExistsAsync(writer, tx, "FlashcardDecks", cancellationToken).ConfigureAwait(false))
            await FlashcardTrashContents.RestoreAsync(writer, tx, entryId, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>Entries whose cards destroying this entry's decks would take through a foreign key.</summary>
    public static async Task<List<string>> BlockingEntryIdsAsync(
        SqliteConnection writer, SqliteTransaction tx, string entryId, CancellationToken cancellationToken) =>
        await SqliteCommands.TableExistsAsync(writer, tx, "FlashcardDecks", cancellationToken).ConfigureAwait(false)
            ? await FlashcardTrashContents.BlockingEntryIdsAsync(writer, tx, entryId, cancellationToken).ConfigureAwait(false)
            : [];

    public static async Task PurgeDecksAsync(
        SqliteConnection writer,
        SqliteTransaction tx,
        string entryId,
        ILoggerService? logger,
        CancellationToken cancellationToken)
    {
        if (!await SqliteCommands.TableExistsAsync(writer, tx, "FlashcardDecks", cancellationToken).ConfigureAwait(false))
            return;

        await FlashcardTrashContents.DestroyAsync(writer, tx, entryId, logger, cancellationToken).ConfigureAwait(false);
        await TrashSql.ExecuteForEntryAsync(
            writer, tx, "DELETE FROM FlashcardDecks WHERE TrashId = $entry;", entryId, cancellationToken)
            .ConfigureAwait(false);
    }

    public static async Task ReleaseDecksAsync(
        SqliteConnection writer,
        SqliteTransaction tx,
        IReadOnlyCollection<string> entryIds,
        CancellationToken cancellationToken)
    {
        if (!await SqliteCommands.TableExistsAsync(writer, tx, "FlashcardDecks", cancellationToken).ConfigureAwait(false))
            return;

        foreach (var entryId in entryIds)
            await FlashcardTrashContents.ForgetMovesAsync(writer, tx, entryId, cancellationToken).ConfigureAwait(false);

        await TrashSql.ClearMarksAsync(writer, tx, "FlashcardCards", entryIds, cancellationToken).ConfigureAwait(false);
        await TrashSql.ClearMarksAsync(writer, tx, "FlashcardFacts", entryIds, cancellationToken).ConfigureAwait(false);
        await TrashSql.ClearMarksAsync(writer, tx, "FlashcardDecks", entryIds, cancellationToken).ConfigureAwait(false);
    }
}
