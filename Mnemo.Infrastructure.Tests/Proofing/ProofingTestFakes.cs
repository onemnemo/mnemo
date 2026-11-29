using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Enums;
using Mnemo.Core.Models.Proofing;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Proofing;

namespace Mnemo.Infrastructure.Tests.Proofing;

internal sealed class SilentLogger : ILoggerService
{
    public void Log(LogLevel level, string category, string message, Exception? exception = null)
    {
    }
}

internal sealed class MemorySettings : ISettingsService
{
    private readonly Dictionary<string, object?> _values = new(StringComparer.Ordinal);

    public event EventHandler<string>? SettingChanged;

    public TimeSpan WriteDelay { get; set; }

    public MemorySettings Seed<T>(string key, T value)
    {
        _values[key] = value;
        return this;
    }

    // Yields like a real storage read. A synchronous answer would hide read-modify-write races from the tests.
    public async Task<T> GetAsync<T>(string key, T defaultValue = default!)
    {
        await Task.Yield();
        return _values.TryGetValue(key, out var value) && value is T typed ? typed : defaultValue;
    }

    public async Task SetAsync<T>(string key, T value)
    {
        if (WriteDelay > TimeSpan.Zero)
            await Task.Delay(WriteDelay).ConfigureAwait(false);

        _values[key] = value;
        SettingChanged?.Invoke(this, key);
    }

    public Task<bool> ExistsAsync(string key)
        => Task.FromResult(_values.TryGetValue(key, out var value) && value is not null);
}

internal sealed class StubProofingEngine : IProofingEngine
{
    private readonly string[] _flagged;

    public StubProofingEngine(IReadOnlyList<string> languages, params string[] flagged)
    {
        Languages = [.. languages];
        _flagged = flagged;
    }

    public string Id => EngineId;

    public IReadOnlyList<string> Languages { get; }

    public bool Ready { get; set; } = true;

    public string Kind { get; set; } = "spelling";

    public Dictionary<string, string[]> FlaggedFor { get; } = new(StringComparer.OrdinalIgnoreCase);

    public HashSet<string> Unreadable { get; } = new(StringComparer.OrdinalIgnoreCase);

    public bool Suggests { get; set; } = true;

    public string? SuggestionLabel { get; set; }

    public TaskCompletionSource? Gate { get; set; }

    public int CheckCount { get; private set; }

    public string EngineId { get; set; } = "stub";

    public int PriorityValue { get; set; }

    public string Source { get; set; } = ProofingLanguageSource.Bundled;

    public int Priority(string language) => PriorityValue;

    public string SourceOf(string language) => Source;

    public bool IsReady(string language) => Ready && !Unreadable.Contains(language);

    public bool HasFailed(string language) => Unreadable.Contains(language);

    public async ValueTask<IReadOnlyList<ProofingIssue>> CheckAsync(string language, string text, CancellationToken ct)
    {
        CheckCount++;
        if (Gate is not null)
            await Gate.Task.WaitAsync(ct).ConfigureAwait(false);

        if (Unreadable.Contains(language))
            return [];

        var issues = new List<ProofingIssue>();
        foreach (var word in FlaggedFor.TryGetValue(language, out var only) ? only : _flagged)
        {
            var at = text.IndexOf(word, StringComparison.Ordinal);
            if (at < 0)
                continue;

            issues.Add(new ProofingIssue(at, at + word.Length, word, Kind, "error", null, null, null, []));
        }

        return issues;
    }

    public Dictionary<string, string[]> SuggestionsFor { get; } = new(StringComparer.OrdinalIgnoreCase);

    public ValueTask<IReadOnlyList<ProofingFix>> SuggestAsync(
        string language,
        ProofingIssue issue,
        string text,
        CancellationToken ct)
    {
        if (SuggestionsFor.TryGetValue(language, out var several))
        {
            IReadOnlyList<ProofingFix> fixes = [.. several.Select(s => new ProofingFix(s, null))];
            return ValueTask.FromResult(fixes);
        }

        return ValueTask.FromResult<IReadOnlyList<ProofingFix>>(
            Suggests ? [new ProofingFix(SuggestionLabel ?? issue.Text.ToUpperInvariant(), null)] : []);
    }
}
