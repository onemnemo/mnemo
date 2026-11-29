using System.Text.RegularExpressions;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;

namespace Mnemo.Host.Transfer;

/// <summary>Writes one entry per import rather than per warning so a large import avoids thousands of locked appends.</summary>
public static partial class TransferWarningLog
{
    /// <summary>Anchored to a token start so PNG/JPEG and and/or never match.</summary>
    [GeneratedRegex(@"(?:^|(?<=\s))(?:[A-Za-z]:[\\/][^\s]*|\\\\[^\s\\]+\\[^\s]*|~/[^\s]*|/[^\s]+)")]
    private static partial Regex RootedPath();

    public static void Log(ILoggerService logger, string category, IReadOnlyList<TransferWarningDto> warnings)
    {
        if (warnings.Count == 0)
            return;

        var groups = warnings
            .GroupBy(warning => (warning.Key, Reason: ReasonOf(warning)))
            .Select(group =>
            {
                var names = group.Select(FormatIdentity).ToList();
                var reason = group.Key.Reason is { } text ? $": {text}" : string.Empty;
                return $"{group.Key.Key} x{names.Count}{reason} [{string.Join(", ", names)}]";
            });

        logger.Info(category, string.Join(Environment.NewLine, groups));
    }

    /// <summary>A redacted reason. Null when absent or blank.</summary>
    private static string? ReasonOf(TransferWarningDto warning)
    {
        if (warning.Detail is not { } error && !warning.Params.TryGetValue("error", out error))
            return null;

        var trimmed = error.Trim();
        return trimmed.Length > 0 ? RedactPaths(trimmed) : null;
    }

    /// <summary>Not redacted because a slash in a deck or note name is not a path.</summary>
    private static string FormatIdentity(TransferWarningDto warning)
    {
        var identity = string.Join(
            " ",
            warning.Params.Where(pair => pair.Key != "error").Select(pair => $"{pair.Key}={pair.Value}"));
        return identity.Length > 0 ? identity : warning.Key;
    }

    /// <summary>Every rooted path in <paramref name="text"/> cut down to its file name.</summary>
    internal static string RedactPaths(string text)
    {
        return RootedPath().Replace(text, match =>
        {
            var token = match.Value;
            var end = token.Length;
            while (end > 0 && ".,;:)]}\"'".IndexOf(token[end - 1]) >= 0)
                end--;

            var core = token[..end];
            var trailingPunctuation = token[end..];

            // Path.GetFileName splits only on the host separator so a Windows path would pass whole on macOS and Linux.
            var fileName = core[(core.LastIndexOfAny(['\\', '/']) + 1)..];

            return fileName.Length > 0 ? fileName + trailingPunctuation : token;
        });
    }
}
