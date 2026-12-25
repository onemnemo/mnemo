using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Identity;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Flashcards;

/// <summary>Review persists each grade through the study service while Cram persists nothing.</summary>
internal sealed class FlashcardStudySession : IFlashcardSession
{
    /// <summary>A step further out belongs to a later sitting. The card leaves the queue.</summary>
    private static readonly TimeSpan LearnAhead = TimeSpan.FromMinutes(20);

    private readonly IFlashcardStudyService _service;
    private readonly IFsrsScheduler _scheduler;
    private readonly FlashcardClock _clock;
    private readonly FlashcardPreset _preset;
    private readonly FlashcardSchedulingSettings? _settings;
    private readonly string _sessionId = Guid.NewGuid().ToString("N");
    private readonly List<FlashcardView> _queue;
    private readonly Stack<UndoRecord> _undo = new();
    private readonly bool _ahead;
    private int _total;
    private int _completed;

    public FlashcardStudySession(
        IFlashcardStudyService service,
        IFsrsScheduler scheduler,
        FlashcardClock clock,
        FlashcardPreset preset,
        FlashcardSessionMode mode,
        string deckId,
        IReadOnlyList<FlashcardView> initialQueue,
        bool ahead = false,
        ILoggerService? logger = null)
    {
        _ahead = ahead;
        _service = service;
        _scheduler = scheduler;
        _clock = clock;
        _preset = preset;
        try
        {
            _settings = FlashcardSchedulingParams.For(preset);
        }
        catch (ArgumentOutOfRangeException ex)
        {
            // A preset the settings cannot describe must not stop the study.
            logger?.Warning("Flashcards", $"Reviews will not record scheduling settings for preset {preset.Id}: {ex.Message}");
        }

        Mode = mode;
        DeckId = deckId;
        _queue = new List<FlashcardView>(initialQueue);
        _total = _queue.Count;
    }

    public FlashcardSessionMode Mode { get; }
    public string DeckId { get; }
    public bool WritesSchedule => Mode == FlashcardSessionMode.Review;
    public bool IsFinished => _queue.Count == 0;
    public FlashcardView? Current => _queue.Count > 0 ? _queue[0] : null;

    public FlashcardSessionProgress Progress => new(
        New: _queue.Count(v => v.Schedule.FsrsState == FlashcardFsrsState.New),
        Learning: _queue.Count(v => v.Schedule.FsrsState is FlashcardFsrsState.Learning or FlashcardFsrsState.Relearning),
        Due: _queue.Count(v => v.Schedule.FsrsState == FlashcardFsrsState.Review),
        Completed: _completed,
        Total: _total);

    public bool Drop(string cardId)
    {
        var dropped = _queue.RemoveAll(v => string.Equals(v.Card.Id, cardId, StringComparison.Ordinal));
        _total -= dropped;
        return dropped > 0;
    }

    public string DescribeInterval(FlashcardReviewGrade grade)
    {
        var current = Current;
        return current is null ? string.Empty : _scheduler.DescribeInterval(current.Schedule, grade, _clock.Now, _preset);
    }

    public async Task<bool> GradeAsync(FlashcardReviewGrade grade, CancellationToken cancellationToken = default)
    {
        var current = Current;
        if (current is null)
            return false;

        // The stored schedule is read back so a change made while the card waited is not overwritten.
        if (WritesSchedule)
        {
            var stored = await _service.GetScheduleAsync(current.Card.Id, cancellationToken).ConfigureAwait(false);
            // Every queued card had a schedule row, and only deleting the card removes it.
            if (stored is null)
            {
                Drop(current.Card.Id);
                return false;
            }
            if (stored != current.Schedule)
                current = current with { Schedule = stored };
        }

        var now = _clock.Now;
        var updatedSchedule = _scheduler.ApplyGrade(current.Schedule, grade, now, _preset);
        var wasNew = current.Schedule.FsrsState == FlashcardFsrsState.New;

        // Cram writes nothing so it cannot mark a leech.
        var leech = WritesSchedule
            ? FlashcardLeech.Evaluate(current.Schedule, updatedSchedule, _preset)
            : null;

        // One card per piece of material per day. The rest are buried until tomorrow.
        var buryUntil = WritesSchedule && _preset.BuryRelated
            ? _clock.DueAfterDays(now, 1, _preset.DayStartHour)
            : (DateTimeOffset?)null;

        FlashcardReviewReceipt? receipt = null;
        var localDay = _clock.KeyFor(now, _preset.DayStartHour);
        if (WritesSchedule)
        {
            // A card with no prior review logs 0 elapsed days rather than its age.
            var elapsedDays = current.Schedule.LastReviewedAt is null ? 0d : _scheduler.ElapsedDays(current.Schedule, now);
            var scheduledDays = Math.Max(0d, (current.Schedule.DueDate - (current.Schedule.LastReviewedAt ?? current.Schedule.DueDate)).TotalDays);
            // The schedule names the review that moved it. The id is therefore needed before either is written.
            var uid = ReviewUid.For(current.Card.Id, now, grade, FlashcardReviewOrigin.Studied);
            updatedSchedule = updatedSchedule with { LastReviewUid = uid };
            var log = new FlashcardReviewLog(FlashcardReviewLog.Unassigned, current.Card.Id, DeckId, _sessionId,
                grade, now, elapsedDays, scheduledDays, updatedSchedule.Stability, updatedSchedule.Difficulty,
                current.Schedule.FsrsState, updatedSchedule.FsrsState, FlashcardReviewOrigin.Studied, uid,
                TzId: FlashcardSchedulingParams.ZoneId(_clock.Zone), TzOffsetMinutes: FlashcardSchedulingParams.OffsetMinutes(_clock.Zone, now),
                StepIndexAfter: updatedSchedule.LearningStepIndex, DueAfter: updatedSchedule.DueDate);
            receipt = await _service.RecordReviewAsync(new FlashcardReviewEntry(updatedSchedule, log, wasNew, localDay, leech, buryUntil, !_ahead, _settings), cancellationToken).ConfigureAwait(false);
        }

        _queue.RemoveAt(0);
        var buried = buryUntil is null ? Array.Empty<BuriedCard>() : TakeSiblingsOut(current.Card.FactId);
        var stepping = updatedSchedule.FsrsState is FlashcardFsrsState.Learning or FlashcardFsrsState.Relearning;
        // A leech is not requeued because another repetition is not the answer.
        var suspended = leech == FlashcardLeechAction.Suspend;
        var requeued = stepping && !suspended && updatedSchedule.DueDate - now <= LearnAhead;
        // The shown copy gets the mark too so it matches the stored card.
        var markedCard = leech is { } action ? FlashcardLeech.Apply(current.Card, action, now)?.Card : null;
        var updatedView = current with { Schedule = updatedSchedule, Card = markedCard ?? current.Card };
        if (requeued)
            _queue.Insert(NextStepPosition(updatedSchedule.DueDate, now), updatedView);
        else
            _completed++;

        // Buried cards leave the total so the sitting can still finish.
        _total -= buried.Length;

        _undo.Push(new UndoRecord(current, updatedSchedule, receipt?.ReviewId ?? 0, wasNew, localDay, requeued, receipt?.Leech, receipt?.SiblingsHeld ?? Array.Empty<string>(), buried));
        return true;
    }

    /// <summary>Removes the other cards of one piece of material from the queue. Undo restores each card's place.</summary>
    private BuriedCard[] TakeSiblingsOut(string? factId)
    {
        if (string.IsNullOrEmpty(factId))
            return Array.Empty<BuriedCard>();

        var taken = new List<BuriedCard>();
        for (var i = _queue.Count - 1; i >= 0; i--)
        {
            if (!string.Equals(_queue[i].Card.FactId, factId, StringComparison.Ordinal))
                continue;
            taken.Add(new BuriedCard(i, _queue[i]));
            _queue.RemoveAt(i);
        }

        taken.Reverse();
        return taken.ToArray();
    }

    /// <summary>A fixed gap would put a one minute step and a ten minute step in the same place.</summary>
    private int NextStepPosition(DateTimeOffset due, DateTimeOffset now)
    {
        for (var i = 0; i < _queue.Count; i++)
        {
            var waiting = _queue[i].Schedule;
            if (waiting.DueDate <= now)
                continue;
            if (waiting.DueDate > due)
                return i;
        }
        return _queue.Count;
    }

    public bool CanUndo => _undo.Count > 0;

    public async Task<bool> UndoAsync(CancellationToken cancellationToken = default)
    {
        if (_undo.Count == 0)
            return false;

        var record = _undo.Peek();
        var deleted = false;
        if (WritesSchedule && record.ReviewId > 0)
        {
            // A card deleted after its grade has no schedule row left. The rest of the undo still applies.
            deleted = await _service.GetScheduleAsync(record.Before.Card.Id, cancellationToken).ConfigureAwait(false) is null;
            // The lift follows the receipt because the store holds every card of the material.
            if (!await _service.UndoReviewAsync(DeckId, record.Before.Schedule, record.ReviewId, record.LocalDay, record.WasNew,
                    record.Leech, record.SiblingsHeld, !_ahead, record.AfterGrade, cancellationToken).ConfigureAwait(false))
            {
                _undo.Pop();
                return false;
            }
        }

        _undo.Pop();

        var idx = _queue.FindIndex(v => string.Equals(v.Card.Id, record.Before.Card.Id, StringComparison.Ordinal));
        if (idx >= 0)
            _queue.RemoveAt(idx);
        else if (!record.Requeued)
            _completed = Math.Max(0, _completed - 1);

        // Siblings go back lowest first so each returns to its original position.
        foreach (var (position, view) in record.Buried)
            _queue.Insert(Math.Min(position, _queue.Count), view);
        _total += record.Buried.Length;

        // A deleted card is not put back. It leaves the total, unless a requeued copy already left it when dropped.
        if (!deleted)
            _queue.Insert(0, record.Before);
        else if (idx >= 0 || !record.Requeued)
            _total--;
        return true;
    }

    private readonly record struct BuriedCard(int Position, FlashcardView View);

    /// <summary>SiblingsHeld may name cards that were never in the queue.</summary>
    private sealed record UndoRecord(FlashcardView Before, FlashcardSchedule AfterGrade, long ReviewId, bool WasNew, string LocalDay, bool Requeued, FlashcardLeechMark? Leech, IReadOnlyList<string> SiblingsHeld, BuriedCard[] Buried);
}
