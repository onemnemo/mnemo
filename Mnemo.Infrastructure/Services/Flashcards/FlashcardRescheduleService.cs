using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;

namespace Mnemo.Infrastructure.Services.Flashcards;

/// <inheritdoc />
public sealed class FlashcardRescheduleService : IFlashcardRescheduleService
{
    /// <summary>A card set due within the hour would otherwise be told its spacing is an hour.</summary>
    private const double MinIntervalDays = 1d;

    private readonly IFlashcardStore _store;
    private readonly ICardRepository _cards;
    private readonly IScheduleRepository _schedules;
    private readonly IDeckRepository _decks;
    private readonly IPresetRepository _presets;
    private readonly IReviewRepository _reviews;
    private readonly IFsrsScheduler _scheduler;
    private readonly FlashcardClock _clock;
    private readonly IStudyDayService? _studyDay;

    public FlashcardRescheduleService(
        IFlashcardStore store,
        ICardRepository cards,
        IScheduleRepository schedules,
        IDeckRepository decks,
        IPresetRepository presets,
        IReviewRepository reviews,
        IFsrsScheduler scheduler,
        FlashcardClock clock,
        IStudyDayService? studyDay = null)
    {
        _store = store;
        _cards = cards;
        _schedules = schedules;
        _decks = decks;
        _presets = presets;
        _reviews = reviews;
        _scheduler = scheduler;
        _clock = clock;
        _studyDay = studyDay;
    }

    public Task SetDueAsync(IReadOnlyList<string> cardIds, int daysFromNow, bool matchInterval, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(cardIds);
        ArgumentOutOfRangeException.ThrowIfNegative(daysFromNow);
        if (cardIds.Count == 0)
            return Task.CompletedTask;

        var now = _clock.Now;
        return _store.WriteAsync(async (conn, tx, ct) =>
        {
            var presets = new PresetLookup(_decks, _presets, now, await StudyDayHour.ResolveAsync(_studyDay, ct).ConfigureAwait(false));
            var sessionId = FlashcardReviewEvent.NewSessionId();
            foreach (var (card, schedule) in await ActiveAsync(conn, cardIds, ct).ConfigureAwait(false))
            {
                var preset = await presets.ForDeckAsync(conn, card.DeckId, ct).ConfigureAwait(false);
                var due = _clock.DueAfterDays(now, daysFromNow, preset.DayStartHour);
                // A named date lifts a hold that a sibling's answer put on the card today.
                var next = schedule with
                {
                    DueDate = due,
                    FsrsState = FlashcardFsrsState.Review,
                    LearningStepIndex = 0,
                    BuriedUntil = null,
                };

                if (matchInterval)
                {
                    var interval = Math.Max(MinIntervalDays, (due - (schedule.LastReviewedAt ?? now)).TotalDays);
                    next = next with { Stability = _scheduler.StabilityForInterval(interval, preset) };
                }

                if (next == schedule)
                    continue;

                await _schedules.UpsertAsync(conn, tx, next, ct).ConfigureAwait(false);
                await LogAsync(conn, tx, FlashcardReviewEventKind.SetDue, card, schedule, next, sessionId, now, FlashcardSchedulingParams.For(preset), ct).ConfigureAwait(false);
                HintEventDay(card.Id, now);
            }
        }, cancellationToken);
    }

    public Task ResetAsync(IReadOnlyList<string> cardIds, bool keepCounts, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(cardIds);
        if (cardIds.Count == 0)
            return Task.CompletedTask;

        var now = _clock.Now;
        return _store.WriteAsync(async (conn, tx, ct) =>
        {
            var sessionId = FlashcardReviewEvent.NewSessionId();
            foreach (var (card, schedule) in await ActiveAsync(conn, cardIds, ct).ConfigureAwait(false))
            {
                if (schedule.FsrsState == FlashcardFsrsState.New)
                    continue;

                var fresh = FlashcardSchedule.NewFor(schedule.CardId, now) with { BuriedUntil = schedule.BuriedUntil };
                var next = keepCounts
                    ? fresh with { Reps = schedule.Reps, Lapses = schedule.Lapses, LastReviewedAt = schedule.LastReviewedAt }
                    : fresh;
                await _schedules.UpsertAsync(conn, tx, next, ct).ConfigureAwait(false);
                await LogAsync(conn, tx, FlashcardReviewEventKind.Reset, card, schedule, next, sessionId, now, null, ct).ConfigureAwait(false);
                HintEventDay(card.Id, now);
            }
        }, cancellationToken);
    }

    public Task RepositionAsync(IReadOnlyList<string> cardIds, FlashcardQueuePlacement placement, int position, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(cardIds);
        if (cardIds.Count == 0)
            return Task.CompletedTask;

        return _store.WriteAsync(async (conn, tx, ct) =>
        {
            var moving = new Dictionary<string, HashSet<string>>(StringComparer.Ordinal);
            foreach (var (card, schedule) in await ActiveAsync(conn, cardIds, ct).ConfigureAwait(false))
            {
                if (schedule.FsrsState != FlashcardFsrsState.New)
                    continue;
                if (!moving.TryGetValue(card.DeckId, out var ids))
                    moving[card.DeckId] = ids = new HashSet<string>(StringComparer.Ordinal);
                ids.Add(card.Id);
            }

            foreach (var (deckId, ids) in moving)
            {
                var queue = await _schedules.ListNewQueueAsync(conn, deckId, ct).ConfigureAwait(false);
                var reordered = Reorder(queue, ids, placement, position);
                await _schedules.SetDueDatesAsync(conn, tx, Renumber(queue, reordered), ct).ConfigureAwait(false);
            }
        }, cancellationToken);
    }

    public Task<int> CountNewQueueAsync(string deckId, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(deckId);
        return _store.ReadAsync((conn, ct) => _schedules.CountNewQueueAsync(conn, deckId, ct), cancellationToken);
    }

    // Past SyncHints.MaxIdsPerKind cards a bulk change falls back to reading the review days whole.
    private void HintEventDay(string cardId, DateTimeOffset at) =>
        _store.HintAfterCommit(FlashcardSyncKinds.ReviewDay, FlashcardReviewDayBody.EntityId(cardId, at));

    /// <summary>Writes the event for one card in the transaction that changed its schedule.</summary>
    private async Task LogAsync(
        SqliteConnection conn, SqliteTransaction tx, FlashcardReviewEventKind kind, Flashcard card,
        FlashcardSchedule before, FlashcardSchedule after, string sessionId, DateTimeOffset now,
        FlashcardSchedulingSettings? settings, CancellationToken ct)
    {
        if (settings is not null)
            await _reviews.EnsureSettingsAsync(conn, tx, settings, ct).ConfigureAwait(false);

        await _reviews.AppendEventAsync(conn, tx, new FlashcardReviewEvent(
            FlashcardReviewEvent.Unassigned, card.Id, card.DeckId, sessionId, kind, now,
            FlashcardScheduleImage.Of(before), FlashcardScheduleImage.Of(after),
            ParamsId: settings?.Id,
            TzId: FlashcardSchedulingParams.ZoneId(_clock.Zone),
            TzOffsetMinutes: FlashcardSchedulingParams.OffsetMinutes(_clock.Zone, now)), ct).ConfigureAwait(false);
    }

    internal static IReadOnlyList<FlashcardQueueEntry> Reorder(
        IReadOnlyList<FlashcardQueueEntry> queue, ISet<string> movingIds, FlashcardQueuePlacement placement, int position)
    {
        var moving = queue.Where(entry => movingIds.Contains(entry.CardId)).ToList();
        var others = queue.Where(entry => !movingIds.Contains(entry.CardId)).ToList();
        var index = placement switch
        {
            FlashcardQueuePlacement.Start => 0,
            FlashcardQueuePlacement.End => others.Count,
            _ => Math.Clamp(position - 1, 0, others.Count),
        };
        others.InsertRange(index, moving);
        return others;
    }

    /// <summary>Every position is rewritten because cards built at once share a due instant.</summary>
    internal static IReadOnlyList<FlashcardQueueEntry> Renumber(
        IReadOnlyList<FlashcardQueueEntry> queue, IReadOnlyList<FlashcardQueueEntry> reordered)
    {
        if (queue.Count == 0)
            return Array.Empty<FlashcardQueueEntry>();

        var first = queue[0].DueDate;
        var changed = new List<FlashcardQueueEntry>();
        for (var i = 0; i < reordered.Count; i++)
        {
            var due = first.AddTicks(i);
            if (reordered[i].DueDate != due)
                changed.Add(reordered[i] with { DueDate = due });
        }
        return changed;
    }

    /// <summary>Suspended cards are skipped because they are parked on purpose.</summary>
    private async Task<List<(Flashcard Card, FlashcardSchedule Schedule)>> ActiveAsync(
        SqliteConnection conn, IReadOnlyList<string> cardIds, CancellationToken ct)
    {
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var list = new List<(Flashcard, FlashcardSchedule)>();
        foreach (var id in cardIds)
        {
            if (!seen.Add(id))
                continue;
            var card = await _cards.GetAsync(conn, id, ct).ConfigureAwait(false);
            if (card is null || card.State == FlashcardCardState.Suspended)
                continue;
            var schedule = await _schedules.GetAsync(conn, id, ct).ConfigureAwait(false);
            if (schedule is null)
                continue;
            list.Add((card, schedule));
        }
        return list;
    }

    /// <summary>A missing preset falls back to standard. The study session uses the same fallback.</summary>
    private sealed class PresetLookup
    {
        private readonly IDeckRepository _decks;
        private readonly IPresetRepository _presets;
        private readonly DateTimeOffset _now;
        private readonly int? _appHour;
        private readonly Dictionary<string, FlashcardPreset> _byDeck = new(StringComparer.Ordinal);

        public PresetLookup(IDeckRepository decks, IPresetRepository presets, DateTimeOffset now, int? appHour)
        {
            _decks = decks;
            _presets = presets;
            _now = now;
            _appHour = appHour;
        }

        public async Task<FlashcardPreset> ForDeckAsync(SqliteConnection conn, string deckId, CancellationToken ct)
        {
            if (_byDeck.TryGetValue(deckId, out var cached))
                return cached;

            var header = await _decks.GetHeaderAsync(conn, deckId, ct).ConfigureAwait(false);
            var preset = header is null
                ? null
                : await _presets.GetAsync(conn, header.PresetId, ct).ConfigureAwait(false);
            preset = StudyDayHour.Apply(preset ?? FlashcardPreset.CreateStandard(_now), _appHour);
            _byDeck[deckId] = preset;
            return preset;
        }
    }
}
