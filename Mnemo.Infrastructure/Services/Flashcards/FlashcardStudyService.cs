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
public sealed class FlashcardStudyService : IFlashcardStudyService
{
    /// <summary>Forecast columns are plain local dates since each deck snaps its due dates to its own day start.</summary>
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
    private readonly ILoggerService? _logger;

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
        IStudyDayService? studyDay = null,
        ILoggerService? logger = null)
    {
        _logger = logger;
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
            // A deck's share depends on the decks ahead of it when the shared limit is on.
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
            // Ninety days is the ceiling. Past it the projection describes FSRS growth rather than the schedule.
            var span = Math.Clamp(days, 1, 90);

            var today = _clock.Today(ChartDayStartHour);

            // Today uses the cap aware aggregate so the first column matches the due banner and includes overdue cards.
            var todayCounts = await AggregateDueCountsAsync(conn, ct).ConfigureAwait(false);

            var forecast = new List<FlashcardForecastDay>(span)
            {
                new(today, todayCounts.Learning + todayCounts.Due, todayCounts.New),
            };
            if (span == 1)
                return forecast;

            // Each day is the half open window between two consecutive boundaries.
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

            var appHour = await StudyDayHour.ResolveAsync(_studyDay, ct).ConfigureAwait(false);
            var todayByDeck = await DeckDueCountsAsync(conn, appHour, ct).ConfigureAwait(false);

            // Boundaries are per hour because each deck's preset sets when its day starts.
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
        // Handed out in library order so the decks never show more than the shared limit has left.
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
                // The window matches the forecast so the menu count is this queue.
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
                // A session takes what is really left rather than the share the library reserved.
                var shared = await SharedRemainingAsync(conn, appHour, ct).ConfigureAwait(false);
                var newBudget = FlashcardDueCalculator.NewBudget(deckPreset, stat, shared);
                var reviewBudget = FlashcardDueCalculator.ReviewBudget(deckPreset, stat, shared);

                AddBand(items, await _cards.GetActiveViewsAsync(conn, request.DeckId, new[] { 1, 3 }, now, int.MaxValue, now, ct).ConfigureAwait(false), deckPreset.ShuffleOrder);
                AddBand(items, await _cards.GetActiveViewsAsync(conn, request.DeckId, new[] { 2 }, now, reviewBudget, now, ct).ConfigureAwait(false), deckPreset.ShuffleOrder);
                AddBand(items, await _cards.GetActiveViewsAsync(conn, request.DeckId, new[] { 0 }, null, newBudget, now, ct).ConfigureAwait(false), deckPreset.ShuffleOrder);
            }
            else
            {
                // A new card's date is only its queue place. Only real due dates count as due.
                var due = request.Scope == FlashcardSessionScope.Due ? (DateTimeOffset?)now : null;
                var states = request.Scope == FlashcardSessionScope.Due ? new[] { 1, 2, 3 } : null;
                AddBand(items, await _cards.GetActiveViewsAsync(conn, request.DeckId, states, due, int.MaxValue, null, ct).ConfigureAwait(false), deckPreset.ShuffleOrder);
            }

            return (deckPreset, items);
        }, cancellationToken).ConfigureAwait(false);

        return new FlashcardStudySession(this, _scheduler, _clock, preset, request.Mode, request.DeckId, queue, request.AheadDays is not null, _logger);
    }

    /// <summary>Shuffle inside a band only so learning cards and reviews keep their order ahead of new cards.</summary>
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
            var uid = await _reviews.FreeUidAsync(conn, tx, entry.Review, ct).ConfigureAwait(false);
            if (entry.Settings is { } settings)
                await _reviews.EnsureSettingsAsync(conn, tx, settings, ct).ConfigureAwait(false);
            await _schedules.UpsertAsync(conn, tx, entry.UpdatedSchedule with { LastReviewUid = uid }, ct).ConfigureAwait(false);
            var reviewId = await _reviews.AppendAsync(conn, tx, entry.Review with { Uid = uid, ParamsId = entry.Settings?.Id }, ct).ConfigureAwait(false);
            await _dailyStats.IncrementAsync(conn, tx, entry.Review.DeckId, entry.LocalDay,
                entry.IntroducedNewCard ? 1 : 0, entry.ChargesReviewCap && ChargesReviewCap(entry.Review.StateBefore) ? 1 : 0, ct).ConfigureAwait(false);
            await _decks.SetLastStudiedAsync(conn, tx, entry.Review.DeckId, entry.Review.ReviewedAt, ct).ConfigureAwait(false);
            var mark = entry.Leech is { } action
                ? await MarkLeechAsync(conn, tx, entry.Review.CardId, action, entry.Review.ReviewedAt, ct).ConfigureAwait(false)
                : null;
            var held = entry.BurySiblingsUntil is { } until
                ? await HoldSiblingsAsync(conn, tx, entry.Review.CardId, entry.Review.ReviewedAt, until, ct).ConfigureAwait(false)
                : Array.Empty<string>();
            _store.HintAfterCommit(FlashcardSyncKinds.ReviewDay, FlashcardReviewDayBody.EntityId(entry.Review.CardId, entry.Review.ReviewedAt));
            return new FlashcardReviewReceipt(reviewId, mark, held);
        }, cancellationToken);
    }

    public Task<bool> UndoReviewAsync(string deckId, FlashcardSchedule restoredSchedule, long reviewId, string localDay, bool wasNewIntroduction, FlashcardLeechMark? liftLeech = null, IReadOnlyList<string>? releaseSiblings = null, bool chargesReviewCap = true, FlashcardSchedule? expectedCurrent = null, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(restoredSchedule);
        return _store.WriteAsync(async (conn, tx, ct) =>
        {
            var stored = await _schedules.GetAsync(conn, restoredSchedule.CardId, ct).ConfigureAwait(false);
            if (stored is not null && expectedCurrent is not null && !SameAfterGrade(stored, expectedCurrent))
                return false;

            // Only deleting the card removes its schedule row. Writing one back would break the foreign key.
            if (stored is not null)
                await _schedules.UpsertAsync(conn, tx, restoredSchedule, ct).ConfigureAwait(false);
            if (await _reviews.DeleteAsync(conn, tx, reviewId, ct).ConfigureAwait(false) is { } removed && DayIdOf(removed.CardId, removed.ReviewedAt) is { } dayId)
                _store.HintAfterCommit(FlashcardSyncKinds.ReviewDay, dayId);
            // The upsert above keeps the stored value when the restored one is null. A card with no earlier review
            // would then still point at the removed review.
            await _schedules.SetLastReviewUidAsync(conn, tx, restoredSchedule.CardId, restoredSchedule.LastReviewUid, ct).ConfigureAwait(false);
            if (releaseSiblings is { Count: > 0 })
                await _schedules.SetBuriedAsync(conn, tx, releaseSiblings, null, ct).ConfigureAwait(false);
            // The restored state is the one the grade was charged against.
            await _dailyStats.IncrementAsync(conn, tx, deckId, localDay,
                wasNewIntroduction ? -1 : 0, chargesReviewCap && ChargesReviewCap(restoredSchedule.FsrsState) ? -1 : 0, ct).ConfigureAwait(false);
            if (liftLeech is not null)
                await LiftLeechAsync(conn, tx, restoredSchedule.CardId, liftLeech, ct).ConfigureAwait(false);
            return true;
        }, cancellationToken);
    }

    /// <summary>
    /// The study day of a removed answer. Null for a time that cannot be read because a missing hint must not fail
    /// the undo.
    /// </summary>
    private static string? DayIdOf(string cardId, string reviewedAt)
    {
        try
        {
            return FlashcardReviewDayBody.EntityId(cardId, reviewedAt);
        }
        catch (FormatException)
        {
            return null;
        }
    }

    // The hold and the review id are not compared. The grade of a sibling can hold the card and the stored id can
    // differ from the derived one.
    private static bool SameAfterGrade(FlashcardSchedule stored, FlashcardSchedule expected) =>
        stored with { BuriedUntil = null, LastReviewUid = null } == expected with { BuriedUntil = null, LastReviewUid = null };

    /// <summary>Writes only the mark so an edit made since queueing is kept.</summary>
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

    /// <summary>Reads the card again so an edit made since the grade is kept.</summary>
    private async Task LiftLeechAsync(SqliteConnection conn, SqliteTransaction tx, string cardId, FlashcardLeechMark mark, CancellationToken ct)
    {
        var current = await _cards.GetAsync(conn, cardId, ct).ConfigureAwait(false);
        if (current is null)
            return;

        await _cards.UpdateAsync(conn, tx, FlashcardLeech.Lift(current, mark), ct).ConfigureAwait(false);
    }

    /// <summary>A sibling an earlier grade already holds keeps that hold so undoing this grade cannot lift it.</summary>
    private async Task<IReadOnlyList<string>> HoldSiblingsAsync(SqliteConnection conn, SqliteTransaction tx, string cardId, DateTimeOffset now, DateTimeOffset until, CancellationToken ct)
    {
        var siblings = await _facts.GetSiblingIdsAsync(conn, cardId, ct).ConfigureAwait(false);
        return siblings.Count > 0
            ? await _schedules.HoldAsync(conn, tx, siblings, now, until, ct).ConfigureAwait(false)
            : Array.Empty<string>();
    }

    /// <summary>Only an answer on a card already in review spends the review cap.</summary>
    private static bool ChargesReviewCap(FlashcardFsrsState? stateBefore) =>
        stateBefore == FlashcardFsrsState.Review;
}
