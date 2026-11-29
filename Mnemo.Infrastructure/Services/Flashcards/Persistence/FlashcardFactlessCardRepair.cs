using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Flashcards.Persistence;

public interface IFlashcardFactlessCardRepair
{
    /// <summary>Does nothing once the sweep is marked done. Repeat calls are safe.</summary>
    Task RepairAsync(CancellationToken cancellationToken = default);
}

/// <inheritdoc />
public sealed class FlashcardFactlessCardRepair : IFlashcardFactlessCardRepair
{
    /// <summary>The legacy import leaves this backup. Its presence proves the import ran.</summary>
    private const string BackupKey = "flashcards.state.v2.migrated-backup";

    internal const string MarkKey = "flashcards.factless-card-repair";
    internal const int MarkVersion = 1;

    private readonly IFlashcardStore _store;
    private readonly IStorageProvider _storage;
    private readonly ILoggerService _logger;
    private readonly TimeProvider _time;

    public FlashcardFactlessCardRepair(
        IFlashcardStore store,
        IStorageProvider storage,
        ILoggerService logger,
        TimeProvider? time = null)
    {
        _store = store;
        _storage = storage;
        _logger = logger;
        _time = time ?? TimeProvider.System;
    }

    /// <inheritdoc />
    public async Task RepairAsync(CancellationToken cancellationToken = default)
    {
        var mark = await _storage.LoadAsync<RepairMark>(MarkKey).ConfigureAwait(false);
        if (mark.IsSuccess && mark.Value is not null)
            return;

        await _store.InitializeAsync(cancellationToken).ConfigureAwait(false);

        var backup = await _storage.LoadAsync<LegacyImportBackup>(BackupKey).ConfigureAwait(false);
        if (!backup.IsSuccess || backup.Value is null)
        {
            await MarkDoneAsync(0).ConfigureAwait(false);
            return;
        }

        int repaired;
        try
        {
            repaired = await _store.WriteAsync(SweepAsync, cancellationToken).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            // Left unmarked so the next start retries from the same collection because the write rolled back whole.
            _logger.Error("Flashcards", "Repair of imported cards without material failed; it will be retried.", ex);
            throw;
        }

        await MarkDoneAsync(repaired).ConfigureAwait(false);
        if (repaired > 0)
            _logger.Info("Flashcards", $"Gave material back to {repaired} imported card(s) that had none.");
    }

    private async Task<int> SweepAsync(SqliteConnection conn, SqliteTransaction tx, CancellationToken cancellationToken)
    {
        var damaged = await ReadFactlessCardsAsync(conn, tx, cancellationToken).ConfigureAwait(false);
        if (damaged.Count == 0)
            return 0;

        await FlashcardFactBackfill
            .ApplyAsync(new FlashcardMigrationContext(conn, tx, _time, cancellationToken))
            .ConfigureAwait(false);

        foreach (var card in damaged)
        {
            if (card.TrashId is null)
                continue;
            await HoldRepairedRowsAsync(conn, tx, card, cancellationToken).ConfigureAwait(false);
        }

        return damaged.Count;
    }

    /// <remarks>
    /// Includes held cards because a held card left out of the sweep would never be repaired.
    /// </remarks>
    private static async Task<List<FactlessCard>> ReadFactlessCardsAsync(
        SqliteConnection conn, SqliteTransaction tx, CancellationToken cancellationToken)
    {
        var cards = new List<FactlessCard>();
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "SELECT Id, TrashId FROM FlashcardCards WHERE FactId IS NULL ORDER BY rowid;";

        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            cards.Add(new FactlessCard(reader.GetString(0), reader.IsDBNull(1) ? null : reader.GetString(1)));

        return cards;
    }

    /// <remarks>
    /// Siblings share the held entry so restoring it gives them back. Material is held exactly when its deck is
    /// so nothing live points at a hidden deck.
    /// </remarks>
    private static async Task HoldRepairedRowsAsync(
        SqliteConnection conn, SqliteTransaction tx, FactlessCard card, CancellationToken cancellationToken)
    {
        await using (var siblings = conn.CreateCommand())
        {
            siblings.Transaction = tx;
            siblings.CommandText = """
                UPDATE FlashcardCards SET TrashId = $trash
                WHERE TrashId IS NULL
                  AND FactId = (SELECT source.FactId FROM FlashcardCards source WHERE source.Id = $id);
                """;
            siblings.Parameters.AddWithValue("$trash", card.TrashId);
            siblings.Parameters.AddWithValue("$id", card.Id);
            await siblings.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        }

        await using var material = conn.CreateCommand();
        material.Transaction = tx;
        material.CommandText = """
            UPDATE FlashcardFacts
            SET TrashId = (SELECT d.TrashId FROM FlashcardDecks d WHERE d.Id = FlashcardFacts.DeckId)
            WHERE TrashId IS NULL
              AND Id = (SELECT source.FactId FROM FlashcardCards source WHERE source.Id = $id);
            """;
        material.Parameters.AddWithValue("$id", card.Id);
        await material.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    private Task MarkDoneAsync(int repaired) =>
        _storage.SaveAsync(MarkKey, new RepairMark(MarkVersion, _time.GetUtcNow(), repaired));

    private sealed record FactlessCard(string Id, string? TrashId);

    internal sealed record RepairMark(int Version, DateTimeOffset CompletedAtUtc, int Repaired);

    /// <summary>Only whether the import ran matters so the backup is read through a shape with no fields.</summary>
    private sealed record LegacyImportBackup;
}
