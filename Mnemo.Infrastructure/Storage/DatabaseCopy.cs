using System.Globalization;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Enums;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Storage;

/// <summary>Checked copies of the database in the backups folder. The prefix says why a copy was made and the name when.</summary>
internal static class DatabaseCopy
{
    private const string Stamp = "yyyyMMdd-HHmmss";
    private const string UnfinishedSuffix = ".partial";

    private static readonly TimeSpan KeepCopyFor = TimeSpan.FromDays(30);
    private static readonly TimeSpan KeepUnfinishedFor = TimeSpan.FromDays(1);

    /// <summary>The backups folder beside the database.</summary>
    public static string DirectoryFor(string databasePath) =>
        Path.Combine(Path.GetDirectoryName(Path.GetFullPath(databasePath)) ?? ".", "backups");

    /// <summary>
    /// Copies the database behind <paramref name="connection"/> and returns the path. The copy is on disk, undamaged and
    /// accepted by <paramref name="check"/>, which throws to refuse it. Nothing is left behind when this throws.
    /// </summary>
    public static async Task<string> MakeAsync(
        SqliteConnection connection,
        string directory,
        string prefix,
        string suffix,
        DateTimeOffset now,
        Func<SqliteConnection, Task> check,
        CancellationToken ct)
    {
        Directory.CreateDirectory(directory);
        // The id keeps two instances that start together apart.
        var path = Path.Combine(directory, $"{prefix}{now.UtcDateTime.ToString(Stamp, CultureInfo.InvariantCulture)}-{Guid.NewGuid():N}{suffix}.db");
        var unfinished = path + UnfinishedSuffix;
        try
        {
            await using (var cmd = connection.CreateCommand())
            {
                cmd.CommandText = "VACUUM INTO $path";
                cmd.Parameters.AddWithValue("$path", unfinished);
                await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
            }

            await using (var file = new FileStream(unfinished, FileMode.Open, FileAccess.ReadWrite))
                file.Flush(flushToDisk: true);
            await CheckAsync(unfinished, check, ct).ConfigureAwait(false);
            File.Move(unfinished, path);
        }
        catch
        {
            File.Delete(unfinished);
            throw;
        }

        return path;
    }

    private static async Task CheckAsync(string path, Func<SqliteConnection, Task> check, CancellationToken ct)
    {
        var source = new SqliteConnectionStringBuilder { DataSource = path, Mode = SqliteOpenMode.ReadOnly, Pooling = false };
        await using var copy = new SqliteConnection(source.ToString());
        await copy.OpenAsync(ct).ConfigureAwait(false);
        if (await SqliteCommands.ScalarAsync(copy, null, "PRAGMA quick_check;", ct).ConfigureAwait(false) is not "ok")
            throw new InvalidDataException("The copy of the database is damaged.");
        await check(copy).ConfigureAwait(false);
    }

    /// <summary>When a copy was made, by the date in its name. Null when the name holds none.</summary>
    public static DateTime? MadeAt(string path, string prefix)
    {
        var stamp = Path.GetFileName(path)[prefix.Length..];
        return stamp.Length > Stamp.Length &&
            DateTime.TryParseExact(stamp[..Stamp.Length], Stamp, CultureInfo.InvariantCulture,
                DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var made)
            ? made
            : null;
    }

    /// <summary>Deletes copies older than 30 days and unfinished ones older than a day. A failure is logged.</summary>
    public static void DeleteOld(string directory, string prefix, DateTimeOffset now, ILoggerService logger)
    {
        try
        {
            if (!Directory.Exists(directory))
                return;

            foreach (var path in Directory.GetFiles(directory, prefix + "*"))
            {
                var keepFor = path.EndsWith(UnfinishedSuffix, StringComparison.Ordinal) ? KeepUnfinishedFor : KeepCopyFor;
                if (MadeAt(path, prefix) is { } made && now.UtcDateTime - made > keepFor)
                    File.Delete(path);
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            logger.Log(LogLevel.Warning, "Storage", "Deleting an old copy of the database failed.", ex);
        }
    }
}
