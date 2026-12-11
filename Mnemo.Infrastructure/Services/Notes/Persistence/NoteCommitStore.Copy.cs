using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Enums;

namespace Mnemo.Infrastructure.Services.Notes.Persistence;

public sealed partial class NoteCommitStore
{
    internal const string RowsCopyKey = "notes_rows_copy";

    private const string CopyPrefix = "mnemo-pre-rows-";
    private const string CopyStamp = "yyyyMMdd-HHmmss";
    private const string UnfinishedSuffix = ".partial";

    internal static readonly TimeSpan KeepCopyFor = TimeSpan.FromDays(30);

    private static readonly TimeSpan KeepUnfinishedFor = TimeSpan.FromDays(1);

    /// <summary>
    /// Lets notes be saved with block rows, which older versions cannot open. A profile with notes gets one copy of its
    /// database first. Without that copy, notes go on being saved as one value and the next start tries again.
    /// </summary>
    public async Task EnableBlockRowsAsync(TimeProvider? time = null, CancellationToken cancellationToken = default)
    {
        var now = (time ?? TimeProvider.System).GetUtcNow();
        try
        {
            await InitializeAsync(cancellationToken).ConfigureAwait(false);
            await using var connection = await OpenReaderAsync(cancellationToken).ConfigureAwait(false);
            if (await ReadValueAsync<RowsCopyMark>(connection, null, RowsCopyKey, cancellationToken).ConfigureAwait(false) is null)
            {
                if (await ReadValueAsync<List<string>>(connection, null, IndexKey, cancellationToken).ConfigureAwait(false) is { Count: > 0 } index)
                    await CopyDatabaseAsync(connection, now, index.Count, cancellationToken).ConfigureAwait(false);
                await WriteAsync(async (conn, tx, ct) =>
                {
                    await WriteValueAsync(conn, tx, RowsCopyKey, new RowsCopyMark(now), ct).ConfigureAwait(false);
                    return true;
                }, cancellationToken).ConfigureAwait(false);
            }

            _blockRows = true;
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.Log(LogLevel.Warning, "Notes", "Notes are still saved as one value, since preparing for block rows failed.", ex);
        }

        DeleteOldCopies(now);
    }

    private string CopyDirectory =>
        Path.Combine(Path.GetDirectoryName(Path.GetFullPath(new SqliteConnectionStringBuilder(_connectionString).DataSource)) ?? ".", "backups");

    private async Task CopyDatabaseAsync(SqliteConnection connection, DateTimeOffset now, int notes, CancellationToken ct)
    {
        Directory.CreateDirectory(CopyDirectory);
        // The id keeps two instances that start together apart.
        var path = Path.Combine(CopyDirectory, $"{CopyPrefix}{now.UtcDateTime.ToString(CopyStamp, CultureInfo.InvariantCulture)}-{Guid.NewGuid():N}.db");
        var unfinished = path + UnfinishedSuffix;
        try
        {
            await using (var cmd = connection.CreateCommand())
            {
                cmd.CommandText = "VACUUM INTO $path";
                cmd.Parameters.AddWithValue("$path", unfinished);
                await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
            }

            // On disk before any note is converted.
            await using (var file = new FileStream(unfinished, FileMode.Open, FileAccess.ReadWrite))
                file.Flush(flushToDisk: true);
            await CheckCopyAsync(unfinished, notes, ct).ConfigureAwait(false);
            File.Move(unfinished, path);
        }
        catch
        {
            File.Delete(unfinished);
            throw;
        }

        _logger.Log(LogLevel.Info, "Notes", $"Copied the database to {path} before notes are saved with block rows.");
    }

    // A copy that lists fewer notes than were listed before it is not trusted. A trash purge during the copy makes the next start try again.
    private static async Task CheckCopyAsync(string path, int notes, CancellationToken ct)
    {
        var source = new SqliteConnectionStringBuilder { DataSource = path, Mode = SqliteOpenMode.ReadOnly, Pooling = false };
        await using var copy = new SqliteConnection(source.ToString());
        await copy.OpenAsync(ct).ConfigureAwait(false);
        await using (var cmd = copy.CreateCommand())
        {
            cmd.CommandText = "PRAGMA quick_check;";
            if (await cmd.ExecuteScalarAsync(ct).ConfigureAwait(false) is not "ok")
                throw new InvalidDataException("The copy of the database is damaged.");
        }

        if (await ReadValueAsync<List<string>>(copy, null, IndexKey, ct).ConfigureAwait(false) is not { } listed || listed.Count < notes)
            throw new InvalidDataException("The copy of the database is missing notes.");
    }

    // Goes by the date in the name, since a restored profile has no mark for a copy made before the restore.
    private void DeleteOldCopies(DateTimeOffset now)
    {
        try
        {
            if (!Directory.Exists(CopyDirectory))
                return;

            foreach (var path in Directory.GetFiles(CopyDirectory, CopyPrefix + "*"))
            {
                var stamp = Path.GetFileName(path)[CopyPrefix.Length..];
                var keepFor = path.EndsWith(UnfinishedSuffix, StringComparison.Ordinal) ? KeepUnfinishedFor : KeepCopyFor;
                if (stamp.Length > CopyStamp.Length &&
                    DateTime.TryParseExact(stamp[..CopyStamp.Length], CopyStamp, CultureInfo.InvariantCulture,
                        DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var made) &&
                    now.UtcDateTime - made > keepFor)
                    File.Delete(path);
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            _logger.Log(LogLevel.Warning, "Notes", "Deleting an old copy of the database failed.", ex);
        }
    }

    internal sealed record RowsCopyMark(DateTimeOffset At);
}
