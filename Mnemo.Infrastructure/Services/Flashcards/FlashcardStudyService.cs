using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;

namespace Mnemo.Infrastructure.Services.Flashcards;

/// <inheritdoc />
public sealed class FlashcardStudyService : IFlashcardStudyService
{
    /// <summary>
    /// The forecast spans every deck at once, and decks may roll their day over at different hours,
    /// so its columns are plain local calendar dates. A day-scale due date is snapped to the start
    /// of its own deck's day, which is an hour of the date that day is named after, so every deck's
    /// cards land on the column they are scheduled for whichever hour that deck uses.
    /// </summary>
    private const int ChartDayStartHour = 0;

    private readonly IFlashcardStore _store;
    private readonly IDeckRepository _decks;
    private readonly IScheduleRepository _schedules;
    private readonly IPresetRepository _presets;
    private readonly IReviewRepository _reviews;
    private readonly IDailyStatsRepository _dailyStats;
    private readonly ICardRepository _cards;
    private readonly IFactRepository _facts;
    private readonly IFsrsScheduler _scheduler;
    private readonly FlashcardClock _clock;
    private readonly FlashcardSharedBudget? _shared;
    private readonly IStudyDayService? _studyDay;

    public FlashcardStudyService(
        IFlashcardStore store,
        IDeckRepository decks,
        IScheduleRepository schedules,
        IPresetRepository presets,
        IReviewRepository reviews,
        IDailyStatsRepository dailyStats,
        ICardRepository cards,
        IFactRepository facts,
        IFsrsScheduler scheduler,
        FlashcardClock clock,
        FlashcardSharedBudget? shared = null,
        IStudyDayService? studyDay = null)
    {
        _store = store;
        _decks = decks;
        _schedules = schedules;
        _presets = presets;
        _reviews = reviews;
        _dailyStats = dailyStats;
        _cards = cards;
        _facts = facts;
        _scheduler = scheduler;
        _clock = clock;
        _shared = shared;
        _studyDay = studyDay;
    }

    private async Task<SharedRemaining?> SharedRemainingAsync(SqliteConnection conn, int? hour, CancellationToken ct) =>
        _shared is null ? null : await _shared.RemainingAsync(conn, hour, ct).ConfigureAwait(false);

    public Task<FlashcardSchedule?> GetScheduleAsync(string cardId, CancellationToken cancellationToken = default) =>
        _store.ReadAsync((conn, ct) => _schedules.GetAsync(conn, cardId, ct), cancellationToken);

    public Task<FlashcardDueCounts> GetDueCountsAsync(string deckId, CancellationToken cancellationToken = default) =>
        _store.ReadAsync(async (conn, ct) =>
        {
            var header = await _decks.GetHeaderAsync(conn, deckId, ct).ConfigureAwait(false);
            if (header is null)
                return FlashcardDueCounts.Empty;
            var now = _clock.Now;
            var appHour = await StudyDayHour.ResolveAsync(_studyDay, ct).ConfigureAwait(false);
            // With the shared limit on, a deck's share depends on the decks ahead of it in the library.
            if (await SharedRemainingAsync(conn, appHour, ct).ConfigureAwait(false) is not null)
            {
                foreach (var (id, counts) in await DeckDueCountsAsync(conn, appHour, ct).ConfigureAwait(false))
                    if (id == deckId)
                        return counts;
            }
            var raw = await _schedules.GetRawDueCountsAsync(conn, deckId, now, ct).ConfigureAwait(false);
            var preset = StudyDayHour.Apply(
                await _presets.GetAsync(conn, header.PresetId, ct).ConfigureAwait(false) ?? FlashcardPreset.CreateStandard(now),
                appHour);
            var stat = await _dailyStats.GetAsync(conn, deckId, _clock.TodayKey(preset.DayStartHour), ct).ConfigureAwait(false);
            return FlashcardDueCalculator.Cap(raw, preset, stat);
        }, cancellationToken);

    public Task<FlashcardDueCounts> GetAggregateDueCountsAsync(CancellationToken cancellationToken = default) =>
        _store.ReadAsync(AggregateDueCountsAsync, cancellationToken);

    public Task<IReadOnlyList<FlashcardForecastDay>> GetReviewForecastAsync(int days, CancellationToken cancellationToken = default) =>
        _store.ReadAsync<IReadOnlyList<FlashcardForecastDay>>(async (conn, ct) =>
        {
            // Ninety days is the ceiling because past it the projection stops describing a schedule
            // and starts describing FSRS's own interval growth.
            var span = Math.Clamp(days, 1, 90);

            var today = _clock.Today(ChartDayStartHour);

            // Today comes off the same cap-aware aggregate the due-today banner uses rather than off
            // the day query below, so the first column of the chart and the number beside it are one
            // fact instead of two that can disagree. It also folds in everything overdue, which the
            // day query cannot see: an overdue card's due date is in a day that is already past.
            var todayCounts = await AggregateDueCountsAsync(conn, ct).ConfigureAwait(false);

            var forecast = new List<FlashcardForecastDay>(span)
            {
                new(today, todayCounts.Learning + todayCounts.Due, todayCounts.New),
            };
            if (span == 1)
                return forecast;

            // One boundary per remaining day plus a closing one, so day i is the half-open window
            // between consecutive entries.
            var boundaries = new DateTimeOffset[span];
            for (var i = 0; i < span; i++)
                boundaries[i] = _clock.StartOf(today.AddDays(i + 1), ChartDayStartHour);
            var byWindow = await _schedules.GetScheduledCountsByWindowAsync(conn, boundaries, ct).ConfigureAwait(false);

            for (var offset = 1; offset < span; offset++)
                forecast.Add(new FlashcardForecastDay(today.AddDays(offset), byWindow[offset - 1], 0));
            return forecast;
        }, cancellationToken);

    public Task<IReadOnlyDictionary<string, IReadOnlyList<FlashcardForecastDay>>> GetDeckForecastsAsync(int days, CancellationToken cancellationToken = default) =>
        _store.ReadAsync<IReadOnlyDictionary<string, IReadOnlyList<FlashcardForecastDay>>>(async (conn, ct) =>
        {
            var span = Math.Clamp(days, 1, 90);
            var now = _clock.Now;

            // Today is each deck's own cap-aware queue, the same figure the library's due counts show.
            var appHour = await StudyDayHour.ResolveAsync(_studyDay, ct).ConfigureAwait(false);
            var todayByDeck = await DeckDueCountsAsync(conn, appHour, ct).ConfigureAwait(false);

            // Each deck's preset decides when its day starts, so the window boundaries are per hour.
            var hourOf = new Dictionary<string, int>(StringComparer.Ordinal);
            var presets = (await _presets.ListAsync(conn, ct).ConfigureAwait(false)).ToDictionary(p => p.Id, StringComparer.Ordinal);
            foreach (var header in await _decks.ListHeadersAsync(conn, ct).ConfigureAwait(false))
                hourOf[header.Id] = appHour ?? (presets.TryGetValue(header.PresetId, out var preset) ? preset.DayStartHour : FlashcardPreset.CreateStandard(now).DayStartHour);

            var byWindow = new Dictionary<string, int[]>(StringComparer.Ordinal);
            if (span > 1)
            {
                foreach (var hour in hourOf.Values.Distinct())
                {
                    var first = _clock.Today(hour);
                    var boundaries = new DateTimeOffset[span];
                    for (var i = 0; i < span; i++)
                        boundaries[i] = _clock.StartOf(first.AddDays(i + 1), hour);
                    var counted = await _schedules.GetScheduledCountsByDeckWindowAsync(conn, boundaries, now, ct).ConfigureAwait(false);
                    foreach (var (deckId, counts) in counted)
                        if (hourOf.TryGetValue(deckId, out var deckHour) && deckHour == hour)
                            byWindow[deckId] = counts;
                }
            }

            var result = new Dictionary<string, IReadOnlyList<FlashcardForecastDay>>(StringComparer.Ordinal);
            foreach (var (deckId, counts) in todayByDeck)
            {
                var today = _clock.Today(hourOf.GetValueOrDefault(deckId, ChartDayStartHour));
                var forecast = new List<FlashcardForecastDay>(span)
                {
                    new(today, counts.Learning + counts.Due, counts.New),
                };
                byWindow.TryGetValue(deckId, out var windows);
                for (var offset = 1; offset < span; offset++)
                    forecast.Add(new FlashcardForecastDay(today.AddDays(offset), windows?[offset - 1] ?? 0, 0));
                result[deckId] = forecast;
            }
            return result;
        }, cancellationToken);

    private async Task<FlashcardDueCounts> AggregateDueCountsAsync(SqliteConnection conn, CancellationToken ct)
    {
        var appHour = await StudyDayHour.ResolveAsync(_studyDay, ct).ConfigureAwait(false);
        var total = FlashcardDueCounts.Empty;
        foreach (var (_, counts) in await DeckDueCountsAsync(conn, appHour, ct).ConfigureAwait(false))
            total = total.Add(counts);
        return total;
    }

    private async Task<List<(string DeckId, FlashcardDueCounts Counts)>> DeckDueCountsAsync(SqliteConnection conn, int? appHour, CancellationToken ct)
    {
        var headers = await _decks.ListHeadersAsync(conn, ct).ConfigureAwait(false);
        var presets = await _presets.ListAsync(conn, ct).ConfigureAwait(false);
        var byId = new Dictionary<string, FlashcardPreset>(StringComparer.Ordinal);
        foreach (var p in presets)
            byId[p.Id] = p;

        var now = _clock.Now;
        // Handed out in library order, so the decks together never show more than the shared limit has left.
        var left = await SharedRemainingAsync(conn, appHour, ct).ConfigureAwait(false);
        var perDeck = new List<(string, FlashcardDueCounts)>(headers.Count);
        foreach (var header in headers)
        {
            var raw = await _schedules.GetRawDueCountsAsync(conn, header.Id, now, ct).ConfigureAwait(false);
            var preset = StudyDayHour.Apply(byId.TryGetValue(header.PresetId, out var p) ? p : FlashcardPreset.CreateStandard(now), appHour);
            var stat = await _dailyStats.GetAsync(conn, header.Id, _clock.TodayKey(preset.DayStartHour), ct).ConfigureAwait(false);
            var shown = FlashcardDueCalculator.Cap(raw, preset, stat, left);
            if (left is { } remaining)
                left = new SharedRemaining(remaining.New - shown.New, remaining.Reviews - shown.Due);
            perDeck.Add((header.Id, shown));
        }
        return perDeck;
    }

    public async Task<IFlashcardSession> StartSessionAsync(FlashcardSessionRequest request, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        if (request.Mode == FlashcardSessionMode.Test)
            throw new ArgumentException("Test is a separate typed-practice flow and does not use the FSRS session.", nameof(request));

        var (preset, queue) = await _store.ReadAsync(async (conn, ct) =>
        {
            var now = _clock.Now;
            var header = await _decks.GetHeaderAsync(conn, request.DeckId, ct).ConfigureAwait(false);
            var appHour = await StudyDayHour.ResolveAsync(_studyDay, ct).ConfigureAwait(false);
            var deckPreset = StudyDayHour.Apply(
                header is null
                    ? FlashcardPreset.CreateStandard(now)
                    : await _presets.GetAsync(conn, header.PresetId, ct).ConfigureAwait(false) ?? FlashcardPreset.CreateStandard(now),
                appHour);

            var items = new List<FlashcardView>();
            if (request.Mode == FlashcardSessionMode.Review && request.AheadDays is { } ahead)
            {
                if (ahead is < 1 or > 90)
                    throw new ArgumentOutOfRangeException(nameof(request), "Ahead takes 1 to 90 days.");
                // The window is the forecast's, from the deck's day start, so the menu count is this queue.
                var hour = deckPreset.DayStartHour;
                var today = _clock.Today(hour);
                var from = _clock.StartOf(today.AddDays(1), hour);
                var until = _clock.StartOf(today.AddDays(ahead + 1), hour);
                var band = await _cards.GetActiveViewsAsync(conn, request.DeckId, new[] { 1, 2, 3 }, until, int.MaxValue, now, ct).ConfigureAwait(false);
                items.AddRange(band.Where(view => view.Schedule.DueDate >= from && view.Schedule.DueDate < until));
            }
            else if (request.Mode == FlashcardSessionMode.Review)
            {
                var stat = await _dailyStats.GetAsync(conn, request.DeckId, _clock.TodayKey(deckPreset.DayStartHour), ct).ConfigureAwait(false);
                // A session takes what is really left, not the share the library reserved for it.
                var shared = await SharedRemainingAsync(conn, appHour, ct).ConfigureAwait(false);
                var newBudget = FlashcardDueCalculator.NewBudget(deckPreset, stat, shared);
                var reviewBudget = FlashcardDueCalculator.ReviewBudget(deckPreset, stat, shared);

                AddBand(items, await _cards.GetActiveViewsAsync(conn, request.DeckId, new[] { 1, 3 }, now, int.MaxValue, now, ct).ConfigureAwait(false), deckPreset.ShuffleOrder);
                AddBand(items, await _cards.GetActiveViewsAsync(conn, request.DeckId, new[] { 2 }, now, reviewBudget, now, ct).ConfigureAwait(false), deckPreset.ShuffleOrder);
                AddBand(items, await _cards.GetActiveViewsAsync(conn, request.DeckId, new[] { 0 }, null, newBudget, now, ct).ConfigureAwait(false), deckPreset.ShuffleOrder);
            }
            else // Cram
            {
                // Burying is a scheduling courtesy, and cram is a deliberate walk through the deck.
                // Someone who asked for the whole deck gets the whole deck.
                // Due cards are the ones with a real due date. A new card's date is only its queue place.
                var due = request.Scope == FlashcardSessionScope.Due ? (DateTimeOffset?)now : null;
                var states = request.Scope == FlashcardSessionScope.Due ? new[] { 1, 2, 3 } : null;
                AddBand(items, await _cards.GetActiveViewsAsync(conn, request.DeckId, states, due, int.MaxValue, null, ct).ConfigureAwait(false), deckPreset.ShuffleOrder);
            }

            return (deckPreset, items);
        }, cancellationToken).ConfigureAwait(false);

        return new FlashcardStudySession(this, _scheduler, _clock, preset, request.Mode, request.DeckId, queue, request.AheadDays is not null);
    }

    /// <summary>
    /// Appends one band of the queue, shuffled when the preset asks for it.
    /// </summary>
    /// <remarks>
    /// Shuffling happens inside a band rather than across the whole queue, so the order between
    /// bands survives. Learning cards are already overdue and reviews are the day's plan; a
    /// shuffle of the concatenation would let a card being seen for the first time outrank both.
    /// </remarks>
    private static void AddBand(List<FlashcardView> queue, IReadOnlyList<FlashcardView> band, bool shuffle)
    {
        if (!shuffle)
        {
            queue.AddRange(band);
            return;
        }

        var shuffled = band.ToArray();
        Random.Shared.Shuffle(shuffled);
        queue.AddRange(shuffled);
    }

    public Task<FlashcardReviewReceipt> RecordReviewAsync(FlashcardReviewEntry entry, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(entry);
        return _store.WriteAsync(async (conn, tx, ct) =>
        {
            await _schedules.UpsertAsync(conn, tx, entry.UpdatedSchedule, ct).ConfigureAwait(false);
            var reviewId = await _reviews.AppendAsync(conn, tx, entry.Review, ct).ConfigureAwait(false);
            await _dailyStats.IncrementAsync(conn, tx, entry.Review.DeckId, entry.LocalDay,
                entry.IntroducedNewCard ? 1 : 0, entry.ChargesReviewCap && ChargesReviewCap(entry.Review.StateBefore) ? 1 : 0, ct).ConfigureAwait(false);
            await _decks.SetLastStudiedAsync(conn, tx, entry.Review.DeckId, entry.Review.ReviewedAt, ct).ConfigureAwait(false);
            var mark = entry.Leech is { } action
                ? await MarkLeechAsync(conn, tx, entry.Review.CardId, action, entry.Review.ReviewedAt, ct).ConfigureAwait(false)
                : null;
            var held = entry.BurySiblingsUntil is { } until
                ? await HoldSiblingsAsync(conn, tx, entry.Review.CardId, entry.Review.ReviewedAt, until, ct).ConfigureAwait(false)
                : Array.Empty<string>();
            return new FlashcardReviewReceipt(reviewId, mark, held);
        }, cancellationToken);
    }

    public Task UndoReviewAsync(string deckId, FlashcardSchedule restoredSchedule, long reviewId, string localDay, bool wasNewIntroduction, FlashcardLeechMark? liftLeech = null, IReadOnlyList<string>? releaseSiblings = null, bool chargesReviewCap = true, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(restoredSchedule);
        return _store.WriteAsync(async (conn, tx, ct) =>
        {
            await _schedules.UpsertAsync(conn, tx, restoredSchedule, ct).ConfigureAwait(false);
            await _reviews.DeleteAsync(conn, tx, reviewId, ct).ConfigureAwait(false);
            if (releaseSiblings is { Count: > 0 })
                await _schedules.SetBuriedAsync(conn, tx, releaseSiblings, null, ct).ConfigureAwait(false);
            // restoredSchedule is the card as it was before the grade, so its state is the same
            // one the grade was charged against.
            await _dailyStats.IncrementAsync(conn, tx, deckId, localDay,
                wasNewIntroduction ? -1 : 0, chargesReviewCap && ChargesReviewCap(restoredSchedule.FsrsState) ? -1 : 0, ct).ConfigureAwait(false);
            if (liftLeech is not null)
                await LiftLeechAsync(conn, tx, restoredSchedule.CardId, liftLeech, ct).ConfigureAwait(false);
        }, cancellationToken);
    }

    /// <summary>
    /// Puts the leech mark on the card as it is stored right now, and reports which parts of it
    /// were new. Null when the card is gone or already carries the whole mark.
    /// </summary>
    /// <remarks>
    /// The session only ever holds the copy of the card it queued, which can be a whole sitting old
    /// by the time a grade crosses the threshold. Writing that copy back would carry its text, deck,
    /// flag and attachments over whatever the card has become since, so the mark is applied to the
    /// stored row inside the same transaction as the grade and nothing else on the row moves.
    /// </remarks>
    private async Task<FlashcardLeechMark?> MarkLeechAsync(SqliteConnection conn, SqliteTransaction tx, string cardId, FlashcardLeechAction action, DateTimeOffset now, CancellationToken ct)
    {
        var current = await _cards.GetAsync(conn, cardId, ct).ConfigureAwait(false);
        if (current is null)
            return null;

        var applied = FlashcardLeech.Apply(current, action, now);
        if (applied is null)
            return null;

        await _cards.UpdateAsync(conn, tx, applied.Value.Card, ct).ConfigureAwait(false);
        return applied.Value.Mark;
    }

    /// <summary>
    /// Takes the parts of a leech mark the grade added back off the card as it is stored right now,
    /// and nothing else.
    /// </summary>
    /// <remarks>
    /// Undo can come a whole sitting after the grade, so the card is read again rather than restored
    /// from the copy the session queued; an edit, a deck move or a tag added in between stays. The
    /// modified time stays as it is too, because the row really did change twice.
    /// </remarks>
    private async Task LiftLeechAsync(SqliteConnection conn, SqliteTransaction tx, string cardId, FlashcardLeechMark mark, CancellationToken ct)
    {
        var current = await _cards.GetAsync(conn, cardId, ct).ConfigureAwait(false);
        if (current is null)
            return;

        await _cards.UpdateAsync(conn, tx, FlashcardLeech.Lift(current, mark), ct).ConfigureAwait(false);
    }

    /// <summary>
    /// Puts the rest of a card's material on hold and reports which siblings the hold is new for.
    /// A sibling an earlier grade already holds keeps that hold, so an undo of this grade cannot
    /// lift it. A card with no material has no siblings and nothing happens.
    /// </summary>
    private async Task<IReadOnlyList<string>> HoldSiblingsAsync(SqliteConnection conn, SqliteTransaction tx, string cardId, DateTimeOffset now, DateTimeOffset until, CancellationToken ct)
    {
        var siblings = await _facts.GetSiblingIdsAsync(conn, cardId, ct).ConfigureAwait(false);
        return siblings.Count > 0
            ? await _schedules.HoldAsync(conn, tx, siblings, now, until, ct).ConfigureAwait(false)
            : Array.Empty<string>();
    }

    /// <summary>
    /// The daily review cap limits how many cards due for review get shown, so only an answer
    /// on a card that was already in review spends it. Introducing a new card and stepping a
    /// learning or relearning card are counted elsewhere, and charging them here would hide
    /// genuine reviews behind repetitions the user did not ask to be limited.
    /// </summary>
    private static bool ChargesReviewCap(FlashcardFsrsState? stateBefore) =>
        stateBefore == FlashcardFsrsState.Review;
}
