using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Enums;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Services.Library;
using Mnemo.Infrastructure.Services.Mindmap.Persistence;

namespace Mnemo.Infrastructure.Storage;

/// <summary>
/// Copies the database before a store upgrades its tables. An older version refuses a database that any store has
/// upgraded. The copy is therefore the only way back to the previous version.
/// </summary>
public static class UpgradeCopy
{
    public const string Prefix = "mnemo-pre-upgrade-";

    private const string Category = "Storage";

    private static readonly TimeSpan RetryWindow = TimeSpan.FromDays(1);

    /// <summary>Every store that refuses a database with a newer version than it knows.</summary>
    internal static readonly (string VersionTable, int Target)[] Stores =
    [
        ("FlashcardSchemaVersion", FlashcardStoreSchema.TargetVersion),
        ("MindmapSchemaVersion", MindmapStoreSchema.TargetVersion),
        ("DatabaseSchemaVersion", DatabaseStoreSchema.TargetVersion),
        ("LibrarySchemaVersion", LibrarySchema.Version),
    ];

    public static Task<string?> MakeBeforeUpgradeAsync(
        string databasePath, ILoggerService logger, TimeProvider? time = null, CancellationToken cancellationToken = default) =>
        MakeBeforeUpgradeAsync(databasePath, Stores, logger, time, cancellationToken);

    /// <summary>
    /// A failed copy must stop startup before any store can advance its schema.
    /// </summary>
    internal static async Task<string?> MakeBeforeUpgradeAsync(
        string databasePath,
        IReadOnlyList<(string VersionTable, int Target)> targets,
        ILoggerService logger,
        TimeProvider? time = null,
        CancellationToken cancellationToken = default)
    {
        var now = (time ?? TimeProvider.System).GetUtcNow();
        var directory = DatabaseCopy.DirectoryFor(databasePath);
        string? made = null;
        try
        {
            if (File.Exists(databasePath))
                made = await CopyIfOlderAsync(databasePath, directory, targets, now, logger, cancellationToken).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.Log(LogLevel.Error, Category, "The database could not be copied. The upgrade was stopped.", ex);
            throw;
        }

        DatabaseCopy.DeleteOld(directory, Prefix, now, logger);
        return made;
    }

    private static async Task<string?> CopyIfOlderAsync(
        string databasePath,
        string directory,
        IReadOnlyList<(string VersionTable, int Target)> targets,
        DateTimeOffset now,
        ILoggerService logger,
        CancellationToken ct)
    {
        var source = new SqliteConnectionStringBuilder { DataSource = databasePath, Mode = SqliteOpenMode.ReadOnly, Pooling = false };
        await using var connection = new SqliteConnection(source.ToString());
        await connection.OpenAsync(ct).ConfigureAwait(false);

        var stored = await ReadVersionsAsync(connection, targets, ct).ConfigureAwait(false);
        if (!targets.Any(t => stored.TryGetValue(t.VersionTable, out var version) && version < t.Target))
            return null;

        // A profile that went back to an older version and is upgraded again has the same versions with newer content.
        var versions = string.Join("-", targets.Select(t => stored.TryGetValue(t.VersionTable, out var v) ? v.ToString(CultureInfo.InvariantCulture) : "0"));
        var previous = Directory.Exists(directory)
            ? Directory.EnumerateFiles(directory, $"{Prefix}*-v{versions}.db")
                .Where(copy => DatabaseCopy.MadeAt(copy, Prefix) is { } made && (now.UtcDateTime - made).Duration() < RetryWindow)
                .MaxBy(copy => DatabaseCopy.MadeAt(copy, Prefix))
            : null;

        var path = await DatabaseCopy.MakeAsync(
            connection, directory, Prefix, $"-v{versions}", now, copy => CheckVersionsAsync(copy, targets, stored, ct), ct).ConfigureAwait(false);
        if (previous is not null)
        {
            try
            {
                if (await SameContentsAsync(previous, path, ct).ConfigureAwait(false))
                {
                    File.Delete(path);
                    return null;
                }
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                logger.Log(LogLevel.Warning, Category, "Could not remove a duplicate upgrade copy. Both copies were kept.", ex);
            }
        }

        logger.Log(LogLevel.Info, Category, $"Copied the database to {path} before upgrading it.");
        return path;
    }

    private static async Task<bool> SameContentsAsync(string previous, string current, CancellationToken ct)
    {
        await using var a = File.OpenRead(previous);
        await using var b = File.OpenRead(current);
        if (a.Length != b.Length)
            return false;

        var first = await SHA256.HashDataAsync(a, ct).ConfigureAwait(false);
        var second = await SHA256.HashDataAsync(b, ct).ConfigureAwait(false);
        return first.AsSpan().SequenceEqual(second);
    }

    private static async Task<Dictionary<string, int>> ReadVersionsAsync(
        SqliteConnection connection, IReadOnlyList<(string VersionTable, int Target)> targets, CancellationToken ct)
    {
        var stored = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (var (table, _) in targets)
        {
            if (!await SqliteCommands.TableExistsAsync(connection, null, table, ct).ConfigureAwait(false))
                continue;
            var value = await SqliteCommands.ScalarAsync(connection, null, $"SELECT MAX(Version) FROM {table};", ct).ConfigureAwait(false);
            if (value is not null and not DBNull)
                stored[table] = Convert.ToInt32(value, CultureInfo.InvariantCulture);
        }

        return stored;
    }

    // A copy that reads other versions than the database it came from is not trusted.
    private static async Task CheckVersionsAsync(
        SqliteConnection copy, IReadOnlyList<(string VersionTable, int Target)> targets, IReadOnlyDictionary<string, int> expected, CancellationToken ct)
    {
        var found = await ReadVersionsAsync(copy, targets, ct).ConfigureAwait(false);
        if (found.Count != expected.Count || found.Any(pair => !expected.TryGetValue(pair.Key, out var v) || v != pair.Value))
            throw new InvalidDataException("The copy of the database reads other versions than the database.");
    }
}
