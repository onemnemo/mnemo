using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace Mnemo.Core.Models;

/// <summary>
/// One warning surfaced by a transfer operation (an import, an export, or a preview of either),
/// carried as a translation key plus the values a locale needs to render it. Never holds English
/// prose: a count, a name or inner error text travels in <see cref="Params"/> so every caller
/// renders the same warning in the reader's own language.
/// </summary>
/// <remarks>
/// Keys resolve against the shared <c>TransferWarnings</c> translation namespace in
/// <c>Mnemo.Infrastructure/Languages</c>. The namespace is not specific to today's adapters: a
/// warning a later feature adds, such as a backup restore evidence dialog or an Anki
/// review-history import, is just another key in the same place.
/// </remarks>
public sealed record TransferWarning
{
    private static readonly IReadOnlyDictionary<string, string> EmptyParams =
        new Dictionary<string, string>(StringComparer.Ordinal);

    public required string Key { get; init; }

    public IReadOnlyDictionary<string, string> Params { get; init; } = EmptyParams;

    /// <summary>
    /// The singular key of a counted warning, read when <see cref="Count"/> takes the "one" form
    /// in the reader's language; <see cref="Key"/> is then the plural key. Null for a warning that
    /// carries no count to agree with.
    /// </summary>
    public string? OneKey { get; init; }

    /// <summary>The count the wording agrees with, also sent as the <c>count</c> param. Without a <see cref="OneKey"/>, <see cref="Key"/> is a base name the client reads the plural forms of.</summary>
    public int? Count { get; init; }

    /// <summary>
    /// How the line is presented: a problem, or news such as how many cards came across. Defaults
    /// to a warning, so only a caller that opts in renders without the warning treatment.
    /// </summary>
    public TransferWarningSeverity Severity { get; init; } = TransferWarningSeverity.Warning;

    /// <summary>The exception text or message behind a reason code. Logged by the host and never sent to the client.</summary>
    public string? Detail { get; init; }

    public static TransferWarning Of(string key) => new() { Key = key };

    /// <summary>A warning for an exception. The client gets a reason code and the exception message stays in <see cref="Detail"/>.</summary>
    public static TransferWarning Failed(string key, Exception ex, params (string Name, string Value)[] parameters) =>
        Build(key, TransferReason.Of(ex), ex.Message, parameters);

    /// <summary>A warning for a failure that only has English text. The text stays in <see cref="Detail"/>.</summary>
    public static TransferWarning Failed(string key, string? detail, params (string Name, string Value)[] parameters) =>
        Build(key, TransferReason.Unknown, detail, parameters);

    private static TransferWarning Build(string key, string reason, string? detail, (string Name, string Value)[] parameters)
    {
        var warning = Of(key, [.. parameters, ("error", reason)]);
        return warning with { Detail = detail };
    }

    public static TransferWarning Of(string key, params (string Name, string Value)[] parameters) =>
        new()
        {
            Key = key,
            Params = parameters.ToDictionary(p => p.Name, p => p.Value, StringComparer.Ordinal)
        };

    /// <summary>
    /// A warning whose wording agrees with <paramref name="count"/>: the client picks
    /// <paramref name="oneKey"/> or <paramref name="manyKey"/> by the reader's plural rules, since
    /// only it knows the language. Both keys are literals so a search finds this call.
    /// </summary>
    public static TransferWarning Counted(
        string oneKey,
        string manyKey,
        int count,
        params (string Name, string Value)[] parameters)
    {
        var merged = parameters.ToDictionary(p => p.Name, p => p.Value, StringComparer.Ordinal);
        merged["count"] = count.ToString(CultureInfo.InvariantCulture);
        return new TransferWarning { Key = manyKey, OneKey = oneKey, Count = count, Params = merged };
    }

    /// <summary>
    /// A warning whose wording agrees with <paramref name="count"/>, with the form picked by the client
    /// from <c>Key_one</c>, <c>Key_few</c>, <c>Key_other</c> and so on in the reader's language.
    /// </summary>
    public static TransferWarning Plural(
        string key,
        int count,
        params (string Name, string Value)[] parameters)
    {
        var merged = parameters.ToDictionary(p => p.Name, p => p.Value, StringComparer.Ordinal);
        merged["count"] = count.ToString(CultureInfo.InvariantCulture);
        return new TransferWarning { Key = key, Count = count, Params = merged };
    }

    /// <summary>The same line reported as information, such as how many cards came across.</summary>
    public TransferWarning AsInfo() => this with { Severity = TransferWarningSeverity.Info };
}

/// <summary>How a transfer line is presented: a problem to look at, or plain information.</summary>
public enum TransferWarningSeverity
{
    Warning,
    Info
}
