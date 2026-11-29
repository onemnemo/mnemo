using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace Mnemo.Core.Models;

/// <summary>It holds a translation key and params. Never English prose.</summary>
/// <remarks>Keys resolve in the shared TransferWarnings namespace in Mnemo.Infrastructure/Languages.</remarks>
public sealed record TransferWarning
{
    private static readonly IReadOnlyDictionary<string, string> EmptyParams =
        new Dictionary<string, string>(StringComparer.Ordinal);

    public required string Key { get; init; }

    public IReadOnlyDictionary<string, string> Params { get; init; } = EmptyParams;

    /// <summary>Null for a warning with no count to agree with.</summary>
    public string? OneKey { get; init; }

    /// <summary>Also sent as the count param. Without OneKey the Key is a base name for plural forms.</summary>
    public int? Count { get; init; }

    /// <summary>Defaults to a warning. Only a caller that opts in renders without the warning treatment.</summary>
    public TransferWarningSeverity Severity { get; init; } = TransferWarningSeverity.Warning;

    /// <summary>Logged by the host and never sent to the client.</summary>
    public string? Detail { get; init; }

    public static TransferWarning Of(string key) => new() { Key = key };

    public static TransferWarning Failed(string key, Exception ex, params (string Name, string Value)[] parameters) =>
        Build(key, TransferReason.Of(ex), ex.Message, parameters);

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

    /// <summary>The client picks the key by plural rules. Both keys are literals so a search finds this call.</summary>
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

    /// <summary>The client picks the form from the Key_one and Key_other keys and so on.</summary>
    public static TransferWarning Plural(
        string key,
        int count,
        params (string Name, string Value)[] parameters)
    {
        var merged = parameters.ToDictionary(p => p.Name, p => p.Value, StringComparer.Ordinal);
        merged["count"] = count.ToString(CultureInfo.InvariantCulture);
        return new TransferWarning { Key = key, Count = count, Params = merged };
    }

    public TransferWarning AsInfo() => this with { Severity = TransferWarningSeverity.Info };
}

public enum TransferWarningSeverity
{
    Warning,
    Info
}
