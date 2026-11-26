using System;
using System.Collections.Generic;
using System.Linq;
using Mnemo.Core.Services.Proofing;

namespace Mnemo.Infrastructure.Modules.Proofing;

/// <summary>
/// Holds every registered engine and answers which of them serve a language.
/// <para>
/// Engines arrive from dependency injection, so a second one is a registration rather than a change
/// here.
/// </para>
/// </summary>
public sealed class ProofingEngineRegistry : IProofingEngineRegistry
{
    private readonly IReadOnlyList<IProofingEngine> _engines;

    public ProofingEngineRegistry(IEnumerable<IProofingEngine> engines)
    {
        _engines = [.. engines];
    }

    public IReadOnlyList<IProofingEngine> Engines => _engines;

    public IReadOnlyList<string> Languages =>
        [.. _engines
            .SelectMany(e => e.Languages)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .OrderBy(l => l, StringComparer.OrdinalIgnoreCase)];

    public IReadOnlyList<IProofingEngine> EnginesFor(string language)
    {
        if (string.IsNullOrWhiteSpace(language))
            return [];

        // A failed engine gives way to the next one, so a broken system checker falls back to the
        // bundled dictionary. When every engine has failed the best one still answers, so the
        // language reads as broken rather than missing.
        IProofingEngine? best = null;
        var bestPriority = 0;
        var bestFailed = true;
        foreach (var engine in _engines)
        {
            if (!engine.Languages.Contains(language, StringComparer.OrdinalIgnoreCase))
                continue;

            var priority = engine.Priority(language);
            var failed = engine.HasFailed(language);
            if (best is null || (bestFailed && !failed) || (failed == bestFailed && priority > bestPriority))
            {
                best = engine;
                bestPriority = priority;
                bestFailed = failed;
            }
        }

        return best is null ? [] : [best];
    }

    public string? Find(string? id) =>
        string.IsNullOrWhiteSpace(id)
            ? null
            : Languages.FirstOrDefault(l => string.Equals(l, id, StringComparison.OrdinalIgnoreCase));

    public IReadOnlyList<string> Canonical(IEnumerable<string?>? ids)
    {
        if (ids is null)
            return [];

        var known = Languages.ToDictionary(l => l, StringComparer.OrdinalIgnoreCase);
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var canonical = new List<string>();
        foreach (var id in ids)
        {
            if (!string.IsNullOrWhiteSpace(id) && known.TryGetValue(id, out var spelled) && seen.Add(spelled))
                canonical.Add(spelled);
        }

        return canonical;
    }
}
