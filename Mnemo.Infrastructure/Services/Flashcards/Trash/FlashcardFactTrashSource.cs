using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Services.Trash;
using Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;

namespace Mnemo.Infrastructure.Services.Flashcards.Trash;

public sealed class FlashcardFactTrashSource : ITrashSource
{
    public const string TrashKind = "fact";

    private static readonly string[] Above = ["LibraryFolders", "FlashcardDecks"];

    private const string SnapshotSql = """
        SELECT f.ValuesJson, t.SortFieldId, d.Name, f.TypeId, t.Name FROM FlashcardFacts f
        LEFT JOIN FlashcardCardTypes t ON t.Id = f.TypeId
        LEFT JOIN FlashcardDecks d ON d.Id = f.DeckId AND d.TrashId IS NULL
        """;

    private readonly IFlashcardStore _store;
    private readonly ILoggerService? _logger;

    public FlashcardFactTrashSource(IFlashcardStore store, ILoggerService? logger = null)
    {
        _store = store;
        _logger = logger;
    }

    public string Kind => TrashKind;

    public Task<TrashSnapshot?> PrepareAsync(string itemId, CancellationToken cancellationToken = default) =>
        _store.ReadAsync(async (conn, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = $"{SnapshotSql} WHERE f.Id = $id AND f.TrashId IS NULL;";
            cmd.Parameters.AddWithValue("$id", itemId);

            var snapshot = await ReadSnapshotAsync(cmd, itemId, _logger, ct).ConfigureAwait(false);
            if (snapshot is null)
                return null;

            await using var count = conn.CreateCommand();
            count.CommandText =
                "SELECT COUNT(*) FROM FlashcardCards WHERE FactId = $id AND TrashId IS NULL;";
            count.Parameters.AddWithValue("$id", itemId);
            var contained = System.Convert.ToInt32(await count.ExecuteScalarAsync(ct).ConfigureAwait(false) ?? 0);

            return snapshot with { ContainedCount = contained };
        }, cancellationToken);

    public Task<TrashSnapshot?> CaptureAsync(string itemId, string entryId, CancellationToken cancellationToken = default) =>
        _store.WriteAsync(async (writer, tx, ct) =>
        {
            _store.HintAfterCommit(FlashcardSyncKinds.ReviewDay);
            TrashSnapshot? snapshot;
            await using (var read = writer.CreateCommand())
            {
                read.Transaction = tx;
                read.CommandText = $"{SnapshotSql} WHERE f.Id = $id AND (f.TrashId IS NULL OR f.TrashId = $entry);";
                read.Parameters.AddWithValue("$id", itemId);
                read.Parameters.AddWithValue("$entry", entryId);
                snapshot = await ReadSnapshotAsync(read, itemId, _logger, ct).ConfigureAwait(false);
            }

            if (snapshot is null)
                return null;

            await TrashSql
                .MarkAsync(writer, tx, "FlashcardFacts", [itemId], entryId, ct)
                .ConfigureAwait(false);

            // Cards in other decks are taken as well. A card without its material cannot be maintained.
            await TrashSql.ExecuteForEntryAsync(
                writer,
                tx,
                """
                UPDATE FlashcardCards SET TrashId = $entry
                WHERE TrashId IS NULL
                  AND FactId IN (SELECT Id FROM FlashcardFacts WHERE TrashId = $entry);
                """,
                entryId,
                ct).ConfigureAwait(false);

            var contained = await FlashcardTrashContents
                .HeldCardCountAsync(writer, tx, entryId, ct)
                .ConfigureAwait(false);

            return snapshot with { ContainedCount = contained };
        }, cancellationToken);

    public Task<TrashRestore> RestoreAsync(
        string entryId,
        TrashRestoreTarget? target = null,
        CancellationToken cancellationToken = default) =>
        _store.WriteAsync(async (writer, tx, ct) =>
        {
            _store.HintAfterCommit(FlashcardSyncKinds.ReviewDay);
            var placement = await FlashcardTrashPlacement
                .ResolveAsync(writer, tx, "FlashcardFacts", entryId, target, ct)
                .ConfigureAwait(false);

            if (placement.Restore is { } refusal)
                return refusal;

            if (placement.MoveToId is { } deckId)
            {
                await using var moveFact = writer.CreateCommand();
                moveFact.Transaction = tx;
                moveFact.CommandText = "UPDATE FlashcardFacts SET DeckId = $deck WHERE TrashId = $entry;";
                moveFact.Parameters.AddWithValue("$deck", deckId);
                moveFact.Parameters.AddWithValue("$entry", entryId);
                await moveFact.ExecuteNonQueryAsync(ct).ConfigureAwait(false);

                await using var moveCards = writer.CreateCommand();
                moveCards.Transaction = tx;
                moveCards.CommandText = """
                    UPDATE FlashcardCards SET DeckId = $deck
                    WHERE TrashId = $entry
                      AND NOT EXISTS (
                          SELECT 1 FROM FlashcardDecks d
                          WHERE d.Id = FlashcardCards.DeckId AND d.TrashId IS NULL);
                    """;
                moveCards.Parameters.AddWithValue("$deck", deckId);
                moveCards.Parameters.AddWithValue("$entry", entryId);
                await moveCards.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
            }

            var entries = new[] { entryId };
            await TrashSql.ClearMarksAsync(writer, tx, "FlashcardCards", entries, ct).ConfigureAwait(false);
            await TrashSql.ClearMarksAsync(writer, tx, "FlashcardFacts", entries, ct).ConfigureAwait(false);

            return new TrashRestore(TrashRestoreOutcome.Restored, placement.DeckId, placement.DeckName);
        }, cancellationToken);

    public Task<TrashPurge> PurgeAsync(string entryId, CancellationToken cancellationToken = default) =>
        _store.WriteAsync(async (writer, tx, ct) =>
        {
            var blocking = await FlashcardTrashContents
                .BlockingEntryIdsAsync(writer, tx, entryId, ct)
                .ConfigureAwait(false);
            if (blocking.Count > 0)
                return TrashPurge.Blocked(blocking);

            await FlashcardTrashContents.DestroyAsync(writer, tx, entryId, _logger, ct).ConfigureAwait(false);
            return TrashPurge.Done();
        }, cancellationToken);

    public Task<bool> HoldsAsync(string entryId, CancellationToken cancellationToken = default) =>
        _store.ReadAsync((conn, ct) =>
            TrashSql.HoldsAsync(conn, "FlashcardFacts", Above, entryId, ct), cancellationToken);

    public Task<IReadOnlyCollection<string>> HeldEntryIdsAsync(CancellationToken cancellationToken = default) =>
        _store.ReadAsync((conn, ct) =>
            TrashSql.HeldEntryIdsAsync(conn, "FlashcardFacts", Above, ct), cancellationToken);

    public Task ReleaseAsync(IReadOnlyCollection<string> entryIds, CancellationToken cancellationToken = default) =>
        _store.WriteAsync(async (writer, tx, ct) =>
        {
            _store.HintAfterCommit(FlashcardSyncKinds.ReviewDay);
            await TrashSql.ClearMarksAsync(writer, tx, "FlashcardCards", entryIds, ct).ConfigureAwait(false);
            await TrashSql.ClearMarksAsync(writer, tx, "FlashcardFacts", entryIds, ct).ConfigureAwait(false);
        }, cancellationToken);

    /// <summary>The heading is the sort field. Otherwise it is the first filled field.</summary>
    private static async Task<TrashSnapshot?> ReadSnapshotAsync(
        SqliteCommand cmd, string factId, ILoggerService? logger, CancellationToken cancellationToken)
    {
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        if (!await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            return null;

        var values = FlashcardFactSqlMap.ReadValues(
            reader.IsDBNull(0) ? null : reader.GetString(0), logger, $"fact {factId}");
        var sortFieldId = reader.IsDBNull(1) ? null : reader.GetString(1);
        var deckName = reader.IsDBNull(2) ? null : reader.GetString(2);

        var isOcclusion = !reader.IsDBNull(3) && reader.GetString(3) == FlashcardCardType.OcclusionId;
        var title = sortFieldId is not null
            && !(isOcclusion && sortFieldId == FlashcardCardType.OcclusionMasksFieldId)
            && values.TryGetValue(sortFieldId, out var sorted)
            && !string.IsNullOrWhiteSpace(sorted)
                ? sorted
                : null;

        // The masks document is not a heading. The type name stands in for occlusion.
        title ??= isOcclusion
            ? (reader.IsDBNull(4) ? string.Empty : reader.GetString(4))
            : values.Values.FirstOrDefault(v => !string.IsNullOrWhiteSpace(v)) ?? string.Empty;

        return new TrashSnapshot(title, deckName, 0);
    }
}
