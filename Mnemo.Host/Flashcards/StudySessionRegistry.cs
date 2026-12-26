using System.Collections.Concurrent;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Services;

namespace Mnemo.Host.Flashcards;

/// <summary>Sessions live only in memory. An idle sweep removes the ones a client never ends.</summary>
public sealed class StudySessionRegistry
{
    /// <summary>An hour keeps memory bounded because a session holds a card list and an undo stack.</summary>
    public static readonly TimeSpan IdleTimeout = TimeSpan.FromHours(1);

    private readonly ConcurrentDictionary<string, StudySessionEntry> _sessions = new(StringComparer.Ordinal);

    // Gates are never removed because proving nobody waits on one costs more than keeping it.
    private readonly ConcurrentDictionary<string, SemaphoreSlim> _startGates = new(StringComparer.Ordinal);

    /// <remarks>Two starts on one deck would both find nothing to supersede and both register. The gate is per deck.</remarks>
    public async Task<T> StartExclusiveAsync<T>(string deckId, Func<Task<T>> action, CancellationToken cancellationToken)
    {
        var gate = _startGates.GetOrAdd(deckId, _ => new SemaphoreSlim(1, 1));
        await gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            return await action().ConfigureAwait(false);
        }
        finally
        {
            gate.Release();
        }
    }

    public StudySessionEntry Add(
        IFlashcardSession session,
        string deckName,
        FlashcardSessionScope scope,
        FlashcardAutoReveal autoReveal,
        DateTimeOffset startedAt)
    {
        var entry = new StudySessionEntry(
            Guid.NewGuid().ToString("N"), session, deckName, scope, autoReveal, startedAt);
        _sessions[entry.Id] = entry;
        return entry;
    }

    /// <summary>Looks a session up and marks it as still in use. Null when it is unknown or expired.</summary>
    public StudySessionEntry? Get(string sessionId, DateTimeOffset now)
    {
        if (!_sessions.TryGetValue(sessionId, out var entry))
            return null;

        entry.Touch(now);
        return entry;
    }

    /// <summary>A repeated end is not an error.</summary>
    public StudySessionEntry? Remove(string sessionId) =>
        _sessions.TryRemove(sessionId, out var entry) ? entry : null;

    /// <remarks>Two live sessions on one deck would write over each other's grades and charge the daily budget twice.</remarks>
    public IReadOnlyList<StudySessionEntry> RemoveForDeck(string deckId)
    {
        List<StudySessionEntry>? removed = null;
        foreach (var (id, entry) in _sessions)
        {
            if (!string.Equals(entry.Session.DeckId, deckId, StringComparison.Ordinal))
                continue;

            if (_sessions.TryRemove(id, out var taken))
                (removed ??= new List<StudySessionEntry>()).Add(taken);
        }

        return (IReadOnlyList<StudySessionEntry>?)removed ?? Array.Empty<StudySessionEntry>();
    }

    /// <remarks>Swept on request because the host runs no background loop. Entries are returned so the caller can still record them.</remarks>
    public IReadOnlyList<StudySessionEntry> TakeExpired(DateTimeOffset now)
    {
        List<StudySessionEntry>? expired = null;
        foreach (var (id, entry) in _sessions)
        {
            if (now - entry.LastTouched < IdleTimeout)
                continue;

            // Only the caller that removes an entry reports it.
            if (!_sessions.TryRemove(id, out var removed))
                continue;

            // A request may have touched the session between the test and the removal.
            if (now - removed.LastTouched < IdleTimeout)
            {
                _sessions.TryAdd(id, removed);
                continue;
            }

            (expired ??= new List<StudySessionEntry>()).Add(removed);
        }

        return (IReadOnlyList<StudySessionEntry>?)expired ?? Array.Empty<StudySessionEntry>();
    }

    /// <summary>Concurrent end requests can remove each session only once.</summary>
    public IReadOnlyList<StudySessionEntry> TakeAll()
    {
        List<StudySessionEntry>? taken = null;
        foreach (var id in _sessions.Keys)
        {
            if (_sessions.TryRemove(id, out var removed))
                (taken ??= new List<StudySessionEntry>()).Add(removed);
        }

        return (IReadOnlyList<StudySessionEntry>?)taken ?? Array.Empty<StudySessionEntry>();
    }
}

/// <remarks>Not disposable because disposing the gate frees nothing. Ending a session during a grade would fault that request for no gain.</remarks>
public sealed class StudySessionEntry
{
    // Grade and undo both read the queue head and then change it. They must not interleave.
    private readonly SemaphoreSlim _gate = new(1, 1);

    // Stored as ticks so the sweep never reads a half-written value.
    private long _lastTouchedTicks;

    internal StudySessionEntry(
        string id,
        IFlashcardSession session,
        string deckName,
        FlashcardSessionScope scope,
        FlashcardAutoReveal autoReveal,
        DateTimeOffset startedAt)
    {
        Id = id;
        Session = session;
        DeckName = deckName;
        Scope = scope;
        AutoReveal = autoReveal;
        StartedAt = startedAt;
        _lastTouchedTicks = startedAt.UtcTicks;
        StartedEmpty = session.IsFinished;
    }

    public string Id { get; }
    public IFlashcardSession Session { get; }
    public string DeckName { get; }
    public FlashcardSessionScope Scope { get; }
    public FlashcardAutoReveal AutoReveal { get; }
    public DateTimeOffset StartedAt { get; }
    public DateTimeOffset LastTouched => new(Volatile.Read(ref _lastTouchedTicks), TimeSpan.Zero);

    public bool StartedEmpty { get; }

    /// <summary>Always advances under the mutation gate, even when an undo consumes a refused entry.</summary>
    public long Revision { get; private set; }

    // A reply may be lost before the client records the grade in its session summary.
    public string? LastGrade { get; private set; }

    internal void AdvanceRevision(string? lastGrade = null)
    {
        LastGrade = lastGrade;
        Revision++;
    }

    /// <summary>Not the engine's Completed because that counts only cards that left the queue.</summary>
    public int Graded { get; private set; }

    public void Touch(DateTimeOffset now) => Volatile.Write(ref _lastTouchedTicks, now.UtcTicks);

    public void RecordGrade() => Graded++;

    public void RecordUndo() => Graded = Math.Max(0, Graded - 1);

    /// <summary>
    /// The token only cancels the wait for the gate. A started mutation runs to completion.
    /// Abandoning a grade halfway would commit the review without advancing the queue.
    /// </summary>
    public async Task<T> MutateAsync<T>(Func<Task<T>> action, CancellationToken cancellationToken)
    {
        await _gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            return await action().ConfigureAwait(false);
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task MutateAsync(Func<Task> action, CancellationToken cancellationToken)
    {
        await _gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            await action().ConfigureAwait(false);
        }
        finally
        {
            _gate.Release();
        }
    }
}
