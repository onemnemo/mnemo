namespace Mnemo.Core.Models;

public sealed record SpellcheckIssue(
    int Start,
    int Length,
    string Word,
    IReadOnlyList<string> Suggestions);
