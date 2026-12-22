using System;
using System.Collections.Generic;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Enums;
using Mnemo.Infrastructure.Storage;

namespace Mnemo.Infrastructure.Services.Notes.Persistence;

public sealed partial class NoteCommitStore
{
    internal const string RowsCopyKey = "notes_rows_copy";

    private const string CopyPrefix = "mnemo-pre-rows-";

    private volatile bool _copiedThisLaunch;

    /// <summary>Tells the store that startup copied the database before anything upgraded it, so block rows need no second copy.</summary>
    public void UseCopyMadeAtStartup() => _copiedThisLaunch = true;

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
                if (!_copiedThisLaunch &&
                    await ReadValueAsync<List<string>>(connection, null, IndexKey, cancellationToken).ConfigureAwait(false) is { Count: > 0 } index)
                {
                    var path = await DatabaseCopy.MakeAsync(
                        connection, CopyDirectory, CopyPrefix, string.Empty, now, copy => CheckNotesAsync(copy, index.Count, cancellationToken), cancellationToken).ConfigureAwait(false);
                    _logger.Log(LogLevel.Info, "Notes", $"Copied the database to {path} before notes are saved with block rows.");
                }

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

        // Goes by the date in the name, since a restored profile has no mark for a copy made before the restore.
        DatabaseCopy.DeleteOld(CopyDirectory, CopyPrefix, now, _logger);
    }

    private string CopyDirectory => DatabaseCopy.DirectoryFor(new SqliteConnectionStringBuilder(_connectionString).DataSource);

    // A copy that lists fewer notes than were listed before it is not trusted. A trash purge during the copy makes the next start try again.
    private static async Task CheckNotesAsync(SqliteConnection copy, int notes, CancellationToken ct)
    {
        if (await ReadValueAsync<List<string>>(copy, null, IndexKey, ct).ConfigureAwait(false) is not { } listed || listed.Count < notes)
            throw new InvalidDataException("The copy of the database is missing notes.");
    }

    internal sealed record RowsCopyMark(DateTimeOffset At);
}
