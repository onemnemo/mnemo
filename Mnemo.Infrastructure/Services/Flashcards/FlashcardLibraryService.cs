using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Services.Flashcards.Trash;
using Mnemo.Infrastructure.Services.Trash;

namespace Mnemo.Infrastructure.Services.Flashcards;

/// <inheritdoc />
public sealed class FlashcardLibraryService : IFlashcardLibraryService
{
    private const int RetentionWindowDays = 30;

    private readonly IFlashcardStore _store;
    private readonly IFolderRepository _folders;
    private readonly IDeckRepository _decks;
    private readonly ICardRepository _cards;
    private readonly IFactRepository _facts;
    private readonly IScheduleRepository _schedules;
    private readonly IReviewRepository _reviews;
    private readonly IDailyStatsRepository _dailyStats;
    private readonly IPresetRepository _presets;
    private readonly FlashcardClock _clock;
    private readonly FlashcardSharedBudget? _shared;
    private readonly IStudyDayService? _studyDay;
    private readonly ILoggerService? _logger;

    public FlashcardLibraryService(
        IFlashcardStore store,
        IFolderRepository folders,
        IDeckRepository decks,
        ICardRepository cards,
        IFactRepository facts,
        IScheduleRepository schedules,
        IReviewRepository reviews,
        IDailyStatsRepository dailyStats,
        IPresetRepository presets,
        FlashcardClock clock,
        ILoggerService? logger = null,
        FlashcardSharedBudget? shared = null,
        IStudyDayService? studyDay = null)
    {
        _store = store;
        _folders = folders;
        _decks = decks;
        _cards = cards;
        _facts = facts;
        _schedules = schedules;
        _reviews = reviews;
        _dailyStats = dailyStats;
        _presets = presets;
        _clock = clock;
        _logger = logger;
        _shared = shared;
        _studyDay = studyDay;
    }

    public Task<IReadOnlyList<FlashcardFolder>> ListFoldersAsync(CancellationToken cancellationToken = default) =>
        _store.ReadAsync((conn, ct) => _folders.ListAsync(conn, ct), cancellationToken);

    public Task<IReadOnlyList<FlashcardDeckHeader>> ListDeckHeadersAsync(CancellationToken cancellationToken = default) =>
        _store.ReadAsync((conn, ct) => _decks.ListHeadersAsync(conn, ct), cancellationToken);

    public Task<IReadOnlyList<FlashcardDeckSummary>> ListDecksAsync(CancellationToken cancellationToken = default) =>
        _store.ReadAsync(SummariesAsync, cancellationToken);

    public Task<FlashcardDeckSummary?> GetDeckAsync(string deckId, CancellationToken cancellationToken = default) =>
        _store.ReadAsync(async (conn, ct) =>
        {
            var header = await _decks.GetHeaderAsync(conn, deckId, ct).ConfigureAwait(false);
            if (header is null)
                return null;

            var appHour = await StudyDayHour.ResolveAsync(_studyDay, ct).ConfigureAwait(false);
            // With the shared limit on, a deck's share depends on the decks ahead of it in the library.
            if (_shared is not null && await _shared.RemainingAsync(conn, appHour, ct).ConfigureAwait(false) is not null)
                return (await SummariesAsync(conn, ct).ConfigureAwait(false)).FirstOrDefault(summary => summary.Header.Id == deckId);

            var now = _clock.Now;
            var preset = StudyDayHour.Apply(
                await _presets.GetAsync(conn, header.PresetId, ct).ConfigureAwait(false) ?? FlashcardPreset.CreateStandard(now),
                appHour);
            return await BuildSummaryAsync(conn, header, preset, now, _clock.TodayKey(preset.DayStartHour), null, ct).ConfigureAwait(false);
        }, cancellationToken);

    private async Task<IReadOnlyList<FlashcardDeckSummary>> SummariesAsync(SqliteConnection conn, CancellationToken ct)
    {
        var headers = await _decks.ListHeadersAsync(conn, ct).ConfigureAwait(false);
        var presets = await _presets.ListAsync(conn, ct).ConfigureAwait(false);
        var byId = new Dictionary<string, FlashcardPreset>(StringComparer.Ordinal);
        foreach (var p in presets)
            byId[p.Id] = p;

        var now = _clock.Now;
        var appHour = await StudyDayHour.ResolveAsync(_studyDay, ct).ConfigureAwait(false);
        // Handed out in library order, so the decks together never show more than the shared limit has left.
        var left = _shared is null ? null : await _shared.RemainingAsync(conn, appHour, ct).ConfigureAwait(false);
        var summaries = new List<FlashcardDeckSummary>(headers.Count);
        foreach (var header in headers)
        {
            var preset = StudyDayHour.Apply(byId.TryGetValue(header.PresetId, out var p) ? p : FlashcardPreset.CreateStandard(now), appHour);
            var summary = await BuildSummaryAsync(conn, header, preset, now, _clock.TodayKey(preset.DayStartHour), left, ct).ConfigureAwait(false);
            if (left is { } remaining)
                left = new SharedRemaining(remaining.New - summary.DueCounts.New, remaining.Reviews - summary.DueCounts.Due);
            summaries.Add(summary);
        }
        return summaries;
    }

    public Task SaveFolderAsync(FlashcardFolder folder, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(folder);
        return _store.WriteAsync((conn, tx, ct) => _folders.UpsertAsync(conn, tx, folder, _clock.Now, ct), cancellationToken);
    }

    public async Task<FlashcardDeckHeader> CreateDeckAsync(string name, string? folderId = null, string? presetId = null, CancellationToken cancellationToken = default)
    {
        var now = _clock.Now;
        var effectivePreset = presetId;
        if (string.IsNullOrEmpty(effectivePreset))
        {
            // Ensure the shared Standard preset exists so the deck's foreign key is satisfiable.
            await _store.WriteAsync(async (conn, tx, ct) =>
            {
                if (!await _presets.ExistsAsync(conn, FlashcardPreset.StandardPresetId, ct).ConfigureAwait(false))
                    await _presets.UpsertAsync(conn, tx, FlashcardPreset.CreateStandard(now), ct).ConfigureAwait(false);
            }, cancellationToken).ConfigureAwait(false);
            effectivePreset = FlashcardPreset.StandardPresetId;
        }

        var header = new FlashcardDeckHeader(
            Id: Guid.NewGuid().ToString("N"),
            FolderId: folderId,
            PresetId: effectivePreset,
            Name: name,
            Description: null,
            Tags: Array.Empty<string>(),
            SortOrder: 0,
            LastStudied: null,
            CreatedAt: now,
            UpdatedAt: now);
        await _store.WriteAsync((conn, tx, ct) => _decks.UpsertAsync(conn, tx, header, ct), cancellationToken).ConfigureAwait(false);
        return header;
    }

    public Task SaveDeckAsync(FlashcardDeckHeader deck, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(deck);
        return _store.WriteAsync((conn, tx, ct) => _decks.UpsertAsync(conn, tx, deck, ct), cancellationToken);
    }

    public Task MoveDeckAsync(string deckId, string? folderId, int sortOrder, CancellationToken cancellationToken = default) =>
        _store.WriteAsync((conn, tx, ct) => _decks.MoveAsync(conn, tx, deckId, folderId, sortOrder, _clock.Now, ct), cancellationToken);

    /// <summary>
    /// Deletes a deck. Its cards cascade away on their own foreign key, but material has none -
    /// without this, a fact whose cards all lived here would survive its deck forever, unreachable
    /// and still counted as "in use" against a card type. A card moved to another deck before the
    /// delete keeps its material alive; only material left with nothing behind it is removed.
    /// </summary>
    /// <remarks>
    /// Material and cards can disagree about which deck they are in, because moving a card does not
    /// refile the material behind it. So the material this delete has to answer for is not the
    /// material filed under the deck: it is that, plus whatever is behind the cards standing in the
    /// deck right now. Anything left with cards elsewhere keeps them and is refiled where they are,
    /// rather than being left naming a deck row that is about to stop existing.
    /// </remarks>
    public Task<bool> DeleteDeckAsync(string deckId, CancellationToken cancellationToken = default) =>
        _store.WriteAsync(async (conn, tx, ct) =>
        {
            // Nothing below is worth doing for a deck that is not there to delete, and the cascade
            // step in particular must not run against a deck the trash is holding: its cards are
            // held with it and are exactly what a restore needs.
            if (await _decks.GetHeaderAsync(conn, deckId, ct).ConfigureAwait(false) is null)
                return false;

            // Freeform cards own their attachment files outright; cards made from material share
            // theirs with it, so only the freeform ones are gathered before the cascade takes them.
            var owned = new List<string>();
            var cards = await _cards.ListByDeckAsync(conn, deckId, ct).ConfigureAwait(false);
            owned.AddRange(cards.Where(c => c.FactId is null).SelectMany(c => c.Attachments).Select(a => a.FilePath));

            var candidates = await CollectDeckMaterialAsync(conn, deckId, ct).ConfigureAwait(false);

            await FlashcardTrashCascade
                .DestroyHeldCardsInDeckAsync(conn, tx, deckId, _logger, ct)
                .ConfigureAwait(false);

            if (!await _decks.DeleteAsync(conn, tx, deckId, ct).ConfigureAwait(false))
                return false;

            foreach (var fact in candidates)
            {
                var remaining = await _facts.GetCardKeysAsync(conn, fact.Id, ct).ConfigureAwait(false);
                if (remaining.Count == 0)
                {
                    owned.AddRange(fact.Media.Values.SelectMany(list => list).Select(a => a.FilePath));
                    await _facts.DeleteManyAsync(conn, tx, new[] { fact.Id }, ct).ConfigureAwait(false);
                    continue;
                }

                if (!string.Equals(fact.DeckId, deckId, StringComparison.Ordinal))
                    continue;

                if (await _cards.GetFactDeckAsync(conn, fact.Id, ct).ConfigureAwait(false) is { } home)
                    await _facts.UpsertAsync(conn, tx, fact with { DeckId = home }, ct).ConfigureAwait(false);
            }

            await AssetCleanupQueue
                .EnqueueAsync(conn, tx, FlashcardAssetReferences.AssetOwner, owned, _clock.Now, ct)
                .ConfigureAwait(false);
            return true;
        }, cancellationToken);

    /// <summary>Every piece of material a deck's deletion has to decide about, each read once.</summary>
    private async Task<IReadOnlyList<FlashcardFact>> CollectDeckMaterialAsync(
        SqliteConnection conn, string deckId, CancellationToken cancellationToken)
    {
        var byId = new Dictionary<string, FlashcardFact>(StringComparer.Ordinal);
        foreach (var fact in await _facts.ListByDeckAsync(conn, deckId, cancellationToken).ConfigureAwait(false))
            byId[fact.Id] = fact;

        foreach (var factId in await _cards.ListFactIdsInDeckAsync(conn, deckId, cancellationToken).ConfigureAwait(false))
        {
            if (byId.ContainsKey(factId))
                continue;
            // Material the trash is holding reads as absent here, which is right: it belongs to a
            // trash entry, and only that entry finishing gets to destroy it.
            if (await _facts.GetAsync(conn, factId, cancellationToken).ConfigureAwait(false) is { } fact)
                byId[factId] = fact;
        }

        return byId.Values.ToList();
    }

    private async Task<FlashcardDeckSummary> BuildSummaryAsync(
        SqliteConnection conn, FlashcardDeckHeader header, FlashcardPreset preset,
        DateTimeOffset now, string today, SharedRemaining? shared, CancellationToken cancellationToken)
    {
        var counts = await _cards.GetCountsAsync(conn, header.Id, cancellationToken).ConfigureAwait(false);
        var raw = await _schedules.GetRawDueCountsAsync(conn, header.Id, now, cancellationToken).ConfigureAwait(false);
        var stat = await _dailyStats.GetAsync(conn, header.Id, today, cancellationToken).ConfigureAwait(false);
        var due = FlashcardDueCalculator.Cap(raw, preset, stat, shared);
        var sample = await _reviews.GetRetentionSampleAsync(conn, header.Id, now.AddDays(-RetentionWindowDays), cancellationToken).ConfigureAwait(false);
        var retention = sample.Total == 0 ? 0 : (int)Math.Round(100.0 * sample.Passed / sample.Total, MidpointRounding.AwayFromZero);
        return new FlashcardDeckSummary(
            header, counts.Total, counts.Active, counts.Suspended, due, retention, sample.Total);
    }
}
