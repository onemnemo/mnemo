using System;
using System.Text;
using Mnemo.Core.Models.Trash;
using Mnemo.Infrastructure.Common;

namespace Mnemo.Infrastructure.Services.Trash;

/// <summary>Offset paging would hide recoverable entries when rows change mid-page. The pair resumes exactly because Id breaks ties.</summary>
internal static class TrashCursor
{
    private const char Separator = '|';

    public static string Encode(TrashEntry entry)
    {
        var raw = $"{SqlTime.Write(entry.DeletedAt)}{Separator}{entry.Id}";
        return Convert.ToBase64String(Encoding.UTF8.GetBytes(raw));
    }

    /// <summary>A stale or hand-edited cursor restarts the listing instead of failing the request.</summary>
    public static bool TryDecode(string? cursor, out DateTimeOffset deletedAt, out string id)
    {
        deletedAt = default;
        id = string.Empty;
        if (string.IsNullOrWhiteSpace(cursor))
            return false;

        string raw;
        try
        {
            raw = Encoding.UTF8.GetString(Convert.FromBase64String(cursor));
        }
        catch (FormatException)
        {
            return false;
        }

        var split = raw.IndexOf(Separator);
        if (split <= 0 || split == raw.Length - 1)
            return false;

        if (!DateTimeOffset.TryParse(
                raw.AsSpan(0, split),
                System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.RoundtripKind,
                out deletedAt))
            return false;

        id = raw[(split + 1)..];
        return true;
    }
}
