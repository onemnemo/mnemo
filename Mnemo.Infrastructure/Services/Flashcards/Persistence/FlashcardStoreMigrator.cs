using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Storage;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Flashcards.Persistence;

/// <summary>The backup key left behind is what the factless card repair checks for.</summary>
public interface IFlashcardStoreMigrator
{
    Task MigrateAsync(CancellationToken cancellationToken = default);
}

/// <inheritdoc />
public sealed class FlashcardStoreMigrator : IFlashcardStoreMigrator
{
    private const string LegacyKey = "flashcards.state.v2";
    private const string BackupKey = "flashcards.state.v2.migrated-backup";
    private const string SkippedKey = "flashcards.state.v2.skipped";
    private const int LegacyFsrsAlgorithm = 1;

    private readonly IFlashcardStore _store;
    private readonly IPresetRepository _presets;
    private readonly IFolderRepository _folders;
    private readonly IDeckRepository _decks;
    private readonly ICardRepository _cards;
    private readonly IScheduleRepository _schedules;
    private readonly IReviewRepository _reviews;
    private readonly ILoggerService _logger;
    private readonly TimeProvider _time;

    public FlashcardStoreMigrator(
        IFlashcardStore store,
        IPresetRepository presets,
        IFolderRepository folders,
        IDeckRepository decks,
        ICardRepository cards,
        IScheduleRepository schedules,
        IReviewRepository reviews,
        ILoggerService logger,
        TimeProvider? time = null)
    {
        _store = store;
        _presets = presets;
        _folders = folders;
        _decks = decks;
        _cards = cards;
        _schedules = schedules;
        _reviews = reviews;
        _logger = logger;
        _time = time ?? TimeProvider.System;
    }

    /// <inheritdoc />
    public async Task MigrateAsync(CancellationToken cancellationToken = default)
    {
        await _store.InitializeAsync(cancellationToken).ConfigureAwait(false);

        if (!await _store.ReadAsync((conn, ct) => NeedsMigrationAsync(conn, ct), cancellationToken).ConfigureAwait(false))
            return;

        await _store.WriteAsync(async (conn, tx, ct) =>
        {
            if (!await NeedsMigrationAsync(conn, ct, tx).ConfigureAwait(false))
                return;

            // Trashed decks count too. Replaying a restored blob would clear their reviews.
            var occupied = await SqliteCommands.ScalarAsync(conn, tx, "SELECT EXISTS (SELECT 1 FROM FlashcardDecks);", ct).ConfigureAwait(false);
            var skip = Convert.ToInt64(occupied) != 0;
            if (!skip)
            {
                var (_, legacy) = await StorageJson.ReadAsync<LegacyState>(conn, tx, LegacyKey, ct).ConfigureAwait(false);
                if (legacy is null)
                    throw new InvalidOperationException("The legacy flashcard collection is empty.");
                await ImportAsync(conn, tx, legacy, ct).ConfigureAwait(false);
            }

            // Preserve the original bytes, including fields this version does not read.
            await using var command = conn.CreateCommand();
            command.Transaction = tx;
            command.CommandText = "INSERT INTO Storage (Key, Value) SELECT $archive, Value FROM Storage WHERE Key = $legacy;";
            command.Parameters.AddWithValue("$archive", skip ? SkippedKey : BackupKey);
            command.Parameters.AddWithValue("$legacy", LegacyKey);
            if (await command.ExecuteNonQueryAsync(ct).ConfigureAwait(false) != 1)
                throw new InvalidOperationException("Could not archive the legacy flashcard collection.");
            command.CommandText = "DELETE FROM Storage WHERE Key = $legacy;";
            if (await command.ExecuteNonQueryAsync(ct).ConfigureAwait(false) != 1)
                throw new InvalidOperationException("Could not retire the legacy flashcard collection.");
        }, cancellationToken).ConfigureAwait(false);
    }

    internal static async Task<bool> HasPendingCollectionAsync(SqliteConnection conn, CancellationToken ct)
    {
        if (!await NeedsMigrationAsync(conn, ct).ConfigureAwait(false))
            return false;

        try
        {
            var (_, legacy) = await StorageJson.ReadAsync<LegacyState>(conn, null, LegacyKey, ct).ConfigureAwait(false);
            return legacy is null || legacy.Decks is { Count: > 0 } || legacy.Folders is { Count: > 0 }
                || legacy.SessionHistory is { Count: > 0 };
        }
        catch (System.Text.Json.JsonException)
        {
            // A damaged collection cannot be assumed empty.
            return true;
        }
    }

    private static async Task<bool> NeedsMigrationAsync(SqliteConnection conn, CancellationToken ct, SqliteTransaction? tx = null)
    {
        if (!await SqliteCommands.TableExistsAsync(conn, tx, "Storage", ct).ConfigureAwait(false))
            return false;
        await using var command = conn.CreateCommand();
        command.Transaction = tx;
        command.CommandText = "SELECT 1 FROM Storage WHERE Key = $legacy AND NOT EXISTS (SELECT 1 FROM Storage WHERE Key = $backup);";
        command.Parameters.AddWithValue("$legacy", LegacyKey);
        command.Parameters.AddWithValue("$backup", BackupKey);
        return await command.ExecuteScalarAsync(ct).ConfigureAwait(false) is not null;
    }

    private async Task ImportAsync(SqliteConnection conn, SqliteTransaction tx, LegacyState legacy, CancellationToken ct)
    {
        var now = _time.GetUtcNow();
        if (await _presets.GetAsync(conn, FlashcardPreset.StandardPresetId, ct).ConfigureAwait(false) is null)
            await _presets.UpsertAsync(conn, tx, FlashcardPreset.CreateStandard(now), ct).ConfigureAwait(false);

        foreach (var folder in legacy.Folders ?? new List<LegacyFolder>())
            await _folders.UpsertAsync(conn, tx,
                new FlashcardFolder(folder.Id, folder.Name, folder.ParentId, folder.Order), now, ct).ConfigureAwait(false);

        var decks = legacy.Decks ?? new List<LegacyDeck>();
        var deckIds = decks.Select(d => d.Id).ToList();
        if (deckIds.Count > 0)
            await ClearReviewsAsync(conn, tx, deckIds, ct).ConfigureAwait(false);

        for (var i = 0; i < decks.Count; i++)
        {
            var deck = decks[i];
            await _decks.UpsertAsync(conn, tx, new FlashcardDeckHeader(
                Id: deck.Id,
                FolderId: deck.FolderId,
                PresetId: FlashcardPreset.StandardPresetId,
                Name: deck.Name,
                Description: deck.Description,
                Tags: deck.Tags ?? Array.Empty<string>(),
                SortOrder: i,
                LastStudied: deck.LastStudied,
                CreatedAt: now,
                UpdatedAt: now), ct).ConfigureAwait(false);

            var isFsrs = deck.SchedulingAlgorithm == LegacyFsrsAlgorithm;
            foreach (var card in deck.Cards ?? new List<LegacyCard>())
            {
                FlashcardSourceInfo? source = card.SourceInfo is { } s && s.SourceType is not null && s.SourceId is not null
                    ? new FlashcardSourceInfo(s.SourceType, s.SourceId, s.DisplayLabel)
                    : null;

                // Tokens become attachments so no renderer has to parse card text.
                var conversion = FlashcardImageTokenConverter.Convert(card.Id, card.Front, card.Back);
                foreach (var warning in conversion.Warnings)
                    _logger.Warning("Flashcards", warning.Message);

                await _cards.UpsertAsync(conn, tx, new Flashcard(
                    Id: card.Id,
                    DeckId: deck.Id,
                    Type: (FlashcardType)card.Type,
                    Front: conversion.CleanFront,
                    Back: conversion.CleanBack,
                    Tags: card.Tags ?? Array.Empty<string>(),
                    State: FlashcardCardState.Active,
                    IsFlagged: false,
                    Attachments: conversion.Attachments,
                    SourceInfo: source,
                    FrontBlocks: null,
                    BackBlocks: null,
                    CreatedAt: now,
                    UpdatedAt: now), ct).ConfigureAwait(false);

                var schedule = isFsrs
                    ? new FlashcardSchedule(card.Id, card.DueDate, card.Stability, card.Difficulty,
                        card.ReviewCount ?? 0, card.LapseCount ?? 0,
                        (FlashcardFsrsState)(card.FsrsState ?? 0), 0, card.LastReviewedAt)
                    : FlashcardSchedule.NewFor(card.Id, now); // SM2, Leitner and Baseline reset to New
                await _schedules.UpsertAsync(conn, tx, schedule, ct).ConfigureAwait(false);
            }
        }

        // Imported cards arrive without material because the fact upgrade ran before they were written. Without this backfill burying does nothing.
        await FlashcardFactBackfill
            .ApplyAsync(new FlashcardMigrationContext(conn, tx, _time, ct))
            .ConfigureAwait(false);

        foreach (var session in legacy.SessionHistory ?? new List<LegacySession>())
        {
            if (session.SessionConfig?.SessionType != 0) // Only Review, type 0, fed the schedule
                continue;
            var sessionId = Guid.NewGuid().ToString("N");
            // The blob kept no per-review stability or starting state so those stay null.
            foreach (var result in session.CardResults ?? new List<LegacyCardResult>())
                await _reviews.AppendAsync(conn, tx, new FlashcardReviewLog(
                    FlashcardReviewLog.Unassigned, result.CardId, session.DeckId, sessionId,
                    (FlashcardReviewGrade)result.Grade, result.ReviewedAt, 0, 0, null, null,
                    null, FlashcardFsrsState.Review), ct).ConfigureAwait(false);
        }
    }

    private static async Task ClearReviewsAsync(SqliteConnection conn, SqliteTransaction tx, IReadOnlyList<string> deckIds, CancellationToken cancellationToken)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        var names = new string[deckIds.Count];
        for (var i = 0; i < deckIds.Count; i++)
        {
            names[i] = "$d" + i;
            cmd.Parameters.AddWithValue(names[i], deckIds[i]);
        }
        cmd.CommandText = $"DELETE FROM FlashcardReviews WHERE DeckId IN ({string.Join(", ", names)});";
        await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    // Mirrors the legacy blob under the default System.Text.Json naming and integer enums.

    private sealed class LegacyState
    {
        public List<LegacyFolder>? Folders { get; set; }
        public List<LegacyDeck>? Decks { get; set; }
        public List<LegacySession>? SessionHistory { get; set; }
    }

    private sealed class LegacyFolder
    {
        public string Id { get; set; } = string.Empty;
        public string Name { get; set; } = string.Empty;
        public string? ParentId { get; set; }
        public int Order { get; set; }
    }

    private sealed class LegacyDeck
    {
        public string Id { get; set; } = string.Empty;
        public string Name { get; set; } = string.Empty;
        public string? FolderId { get; set; }
        public string? Description { get; set; }
        public string[]? Tags { get; set; }
        public DateTimeOffset? LastStudied { get; set; }
        public List<LegacyCard>? Cards { get; set; }
        public int SchedulingAlgorithm { get; set; }
    }

    private sealed class LegacyCard
    {
        public string Id { get; set; } = string.Empty;
        public string DeckId { get; set; } = string.Empty;
        public string? Front { get; set; }
        public string? Back { get; set; }
        public int Type { get; set; }
        public string[]? Tags { get; set; }
        public DateTimeOffset DueDate { get; set; }
        public double? Stability { get; set; }
        public double? Difficulty { get; set; }
        public int? ReviewCount { get; set; }
        public int? LapseCount { get; set; }
        public DateTimeOffset? LastReviewedAt { get; set; }
        public int? FsrsState { get; set; }
        public LegacySource? SourceInfo { get; set; }
    }

    private sealed class LegacySource
    {
        public string? SourceType { get; set; }
        public string? SourceId { get; set; }
        public string? DisplayLabel { get; set; }
    }

    private sealed class LegacySession
    {
        public string DeckId { get; set; } = string.Empty;
        public LegacySessionConfig? SessionConfig { get; set; }
        public List<LegacyCardResult>? CardResults { get; set; }
    }

    private sealed class LegacySessionConfig
    {
        public int SessionType { get; set; }
    }

    private sealed class LegacyCardResult
    {
        public string CardId { get; set; } = string.Empty;
        public int Grade { get; set; }
        public DateTimeOffset ReviewedAt { get; set; }
    }
}
