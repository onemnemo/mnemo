using System.Collections.Generic;

namespace Mnemo.Core.Models.Proofing;

/// <param name="Start">Index of the first character in UTF-16 code units.</param>
/// <param name="Fixes">Empty when they are costly to produce.</param>
public sealed record ProofingIssue(
    int Start,
    int End,
    string Text,
    string Kind,
    string Tone,
    string? RuleId,
    string? TitleKey,
    string? MessageKey,
    IReadOnlyList<ProofingFix> Fixes);
