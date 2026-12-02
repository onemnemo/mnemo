using System;
using System.Collections.Generic;
using System.IO;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Identity;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Sync;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services.Library;
using Mnemo.Infrastructure.Services.Sync.Adapters;

namespace Mnemo.Infrastructure.Services.Notes.Persistence;

/// <summary>Each write reads the stored note inside its own transaction and changes only what it owns.</summary>
public sealed partial class NoteCommitStore : INoteCommitStore, IAsyncDisposable
{
    /// <summary>Readers must not restate this key.</summary>
    public const string IndexKey = "notes_index";

    private readonly ILoggerService _logger;
    private readonly SidGenerator _sids;
    private readonly IChangeOriginAccessor? _origin;
    private readonly string _connectionString;
    private readonly SemaphoreSlim _writeGate = new(1, 1);
    private readonly SemaphoreSlim _initGate = new(1, 1);
    private readonly ISyncChangeHints? _hints;

    // Filled by the write in progress and passed on once it commits; guarded by _writeGate.
    private readonly List<(string Kind, string? Id)> _pendingHints = new();
    private SqliteConnection? _writer;
    private bool _initialized;

    public NoteCommitStore(ILoggerService logger, string? databasePath = null, SidGenerator? sids = null, ISyncChangeHints? hints = null, IChangeOriginAccessor? origin = null, bool blockRows = false)
    {
        _blockRows = blockRows;
        _logger = logger;
        _hints = hints;
        _origin = origin;
        _sids = sids ?? new SidGenerator();
        var dbPath = databasePath ?? MnemoAppPaths.GetLocalUserDataFile("mnemo.db");
        var dbDir = Path.GetDirectoryName(dbPath);
        if (!string.IsNullOrWhiteSpace(dbDir))
            Directory.CreateDirectory(dbDir);
        _connectionString = $"Data Source={dbPath}";
    }

    public event EventHandler<NoteChange>? Changed;

    /// <summary>Tells subscribers a write has committed, after the write gate is released.</summary>
    private void Raise(NoteChangeKind kind, string? noteId, long ver)
    {
        var handler = Changed;
        if (handler is null)
            return;

        try
        {
            handler(this, new NoteChange(noteId, ver, kind, _origin?.Current));
        }
        catch (Exception ex)
        {
            _logger.Error("Notes", "A note change handler failed.", ex);
        }
    }

    public static string NoteKey(string noteId) => $"note_{noteId}";

    /// <summary>Not note_commit_, since a shared note_ prefix makes prefix scans count retired folder rows.</summary>
    internal static string CommitKey(string noteId) => $"notecommit_{noteId}";

    public async Task InitializeAsync(CancellationToken cancellationToken = default)
    {
        if (_initialized)
            return;

        await _initGate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            if (_initialized)
                return;

            var writer = new SqliteConnection(_connectionString);
            await writer.OpenAsync(cancellationToken).ConfigureAwait(false);
            await using (var cmd = writer.CreateCommand())
            {
                cmd.CommandText =
                    "PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;" +
                    "CREATE TABLE IF NOT EXISTS Storage (Key TEXT PRIMARY KEY, Value TEXT);" +
                    HeightsCreateSql +
                    BlockRowsCreateSql +
                    LibrarySchema.CreateSql;
                await cmd.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
            }

            await DropStrayBlockRowsAsync(writer, cancellationToken).ConfigureAwait(false);
            _writer = writer;
            _initialized = true;
        }
        catch (Exception ex)
        {
            _logger.Error("Notes", "Note commit store initialization failed.", ex);
            throw;
        }
        finally
        {
            _initGate.Release();
        }
    }

    public Task<NoteCommitResult> CommitAsync(string noteId, IReadOnlyList<Block>? blocks, long baseVer, string requestId, CancellationToken cancellationToken = default) =>
        CommitBlocksAsync(noteId, baseVer, requestId, null, async (conn, tx, stored, ct) =>
        {
            stored.Note.Blocks = blocks is null ? null : [.. blocks];
            BlockSids.Repair(stored.Note.Blocks, _sids);
            await WriteWholeAsync(conn, tx, noteId, stored.Note, ct).ConfigureAwait(false);
            return true;
        }, cancellationToken);

    public Task<NoteCommitResult> CommitChangeAsync(string noteId, NoteContentChange change, long baseVer, string requestId, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(change);
        return CommitBlocksAsync(noteId, baseVer, requestId, change.Blocks, async (conn, tx, stored, ct) =>
        {
            if (stored.BlockRows is { } count)
                return await ApplyToRowsAsync(conn, tx, noteId, stored, count, change, ct).ConfigureAwait(false);
            if (!TryApply(change, stored.Note))
                return false;
            await WriteWholeAsync(conn, tx, noteId, stored.Note, ct).ConfigureAwait(false);
            return true;
        }, cancellationToken);
    }

    private bool TryApply(NoteContentChange change, Note stored)
    {
        var blocks = stored.Blocks ?? [];
        if (!Fits(change, blocks.Count))
            return false;

        List<Block> next = [.. blocks.Take(change.From), .. change.Blocks, .. blocks.Skip(change.From + change.Removed)];
        if (BlockSids.HashOf(next) != change.SidHash)
            return false;
        // A sid used twice is refused on a whole save too, and that save reports which one.
        if (BlockSids.TryPrepareForCommit(next, _sids) is not null)
            return false;

        Number(next, 0);
        stored.Blocks = next;
        return true;
    }

    /// <param name="added">The blocks a change puts in, when the write does not leave the whole body in hand.</param>
    /// <param name="write">Writes the new body and the note. False when the body does not fit, with nothing written.</param>
    private Task<NoteCommitResult> CommitBlocksAsync(
        string noteId,
        long baseVer,
        string requestId,
        IReadOnlyList<Block>? added,
        Func<SqliteConnection, SqliteTransaction, StoredNote, CancellationToken, Task<bool>> write,
        CancellationToken cancellationToken)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(noteId);
        if (string.IsNullOrWhiteSpace(requestId))
            throw new ArgumentException("A commit needs a request id to be idempotent on retry.", nameof(requestId));

        return WriteNoteAsync(noteId, async (conn, tx, ct) =>
        {
            var stored = await ReadStoredAsync(conn, tx, noteId, ct).ConfigureAwait(false);
            // A held note reads as deleted so writes to one get the same answer as writes to nothing.
            if (stored is null || await IsNoteHeldAsync(conn, tx, noteId, ct).ConfigureAwait(false))
                return new NoteCommitResult(NoteCommitOutcome.NotFound, 0);

            // Checked before the version because a retry of an applied commit has a stale base version.
            var lastRequest = await ReadValueAsync<NoteCommitMark>(conn, tx, CommitKey(noteId), ct).ConfigureAwait(false);
            if (lastRequest is not null && lastRequest.RequestId == requestId)
                // The version of that commit and not the stored one, so an import since then is a conflict on the next save.
                return new NoteCommitResult(NoteCommitOutcome.AlreadyApplied, lastRequest.Ver);

            var ver = stored.Note.Ver;
            if (ver != baseVer)
                return new NoteCommitResult(NoteCommitOutcome.Stale, ver);

            // Only the body is taken from the request so a commit cannot change title sid or folder.
            stored.Note.Ver = ver + 1;
            stored.Note.ModifiedAt = DateTime.UtcNow;
            if (!await write(conn, tx, stored, ct).ConfigureAwait(false))
                return new NoteCommitResult(NoteCommitOutcome.Mismatch, ver);

            await WriteValueAsync(conn, tx, CommitKey(noteId), new NoteCommitMark(requestId, ver + 1), ct).ConfigureAwait(false);
            await EnsureIndexedAsync(conn, tx, noteId, ct).ConfigureAwait(false);
            await NotifyNoteWrittenAsync(conn, tx, stored, added, ct).ConfigureAwait(false);

            HintNote(noteId);
            return new NoteCommitResult(NoteCommitOutcome.Applied, ver + 1);
        }, result => result.Outcome == NoteCommitOutcome.Applied ? (NoteChangeKind.Content, noteId, result.Ver) : null, cancellationToken);
    }

    public Task<NoteCommitResult> UpdateMetadataAsync(string noteId, NoteMetadata metadata, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(noteId);
        ArgumentNullException.ThrowIfNull(metadata);

        return WriteNoteAsync(noteId, async (conn, tx, ct) =>
        {
            var stored = await ReadStoredAsync(conn, tx, noteId, ct).ConfigureAwait(false);
            // A held note reads as deleted so writes to one get the same answer as writes to nothing.
            if (stored is null || await IsNoteHeldAsync(conn, tx, noteId, ct).ConfigureAwait(false))
                return new NoteCommitResult(NoteCommitOutcome.NotFound, 0);

            metadata.ApplyTo(stored.Note);
            stored.Note.ModifiedAt = DateTime.UtcNow;

            // The version counts body revisions because open editors hold it as an edit token.
            await WriteStoredAsync(conn, tx, noteId, stored, ct).ConfigureAwait(false);
            await EnsureIndexedAsync(conn, tx, noteId, ct).ConfigureAwait(false);
            await NotifyNoteWrittenAsync(conn, tx, stored, null, ct).ConfigureAwait(false);

            HintNote(noteId);
            return new NoteCommitResult(NoteCommitOutcome.Applied, stored.Note.Ver);
        }, result => result.Outcome == NoteCommitOutcome.Applied ? (NoteChangeKind.Metadata, noteId, result.Ver) : null, cancellationToken);
    }

    public Task<NoteCommitResult> RenameAsync(string noteId, string title, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(noteId);
        ArgumentNullException.ThrowIfNull(title);

        return WriteNoteAsync(noteId, async (conn, tx, ct) =>
        {
            var stored = await ReadStoredAsync(conn, tx, noteId, ct).ConfigureAwait(false);
            if (stored is null || await IsNoteHeldAsync(conn, tx, noteId, ct).ConfigureAwait(false))
                return new NoteCommitResult(NoteCommitOutcome.NotFound, 0);

            stored.Note.Title = title;
            stored.Note.ModifiedAt = DateTime.UtcNow;

            await WriteStoredAsync(conn, tx, noteId, stored, ct).ConfigureAwait(false);
            await EnsureIndexedAsync(conn, tx, noteId, ct).ConfigureAwait(false);
            await NotifyNoteWrittenAsync(conn, tx, stored, null, ct).ConfigureAwait(false);

            HintNote(noteId);
            return new NoteCommitResult(NoteCommitOutcome.Applied, stored.Note.Ver);
        }, result => result.Outcome == NoteCommitOutcome.Applied ? (NoteChangeKind.Metadata, noteId, result.Ver) : null, cancellationToken);
    }

    public Task<NoteCommitResult> EditTagsAsync(string noteId, IReadOnlyList<string> add, IReadOnlyList<string> remove, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(noteId);
        ArgumentNullException.ThrowIfNull(add);
        ArgumentNullException.ThrowIfNull(remove);

        return WriteNoteAsync(noteId, async (conn, tx, ct) =>
        {
            var stored = await ReadStoredAsync(conn, tx, noteId, ct).ConfigureAwait(false);
            if (stored is null || await IsNoteHeldAsync(conn, tx, noteId, ct).ConfigureAwait(false))
                return new NoteCommitResult(NoteCommitOutcome.NotFound, 0);

            var tags = (stored.Note.Tags ?? []).Where(t => !remove.Contains(t, StringComparer.OrdinalIgnoreCase)).ToList();
            foreach (var tag in add)
            {
                if (!tags.Contains(tag, StringComparer.OrdinalIgnoreCase))
                    tags.Add(tag);
            }

            if (!tags.SequenceEqual(stored.Note.Tags ?? [], StringComparer.Ordinal))
            {
                stored.Note.Tags = tags;
                stored.Note.ModifiedAt = DateTime.UtcNow;
                await WriteStoredAsync(conn, tx, noteId, stored, ct).ConfigureAwait(false);
                await NotifyNoteWrittenAsync(conn, tx, stored, null, ct).ConfigureAwait(false);
            }

            return new NoteCommitResult(NoteCommitOutcome.Applied, stored.Note.Ver);
        }, result => result.Outcome == NoteCommitOutcome.Applied ? (NoteChangeKind.Metadata, noteId, result.Ver) : null, cancellationToken);
    }

    public Task<NoteCommitResult> RenameTagAsync(string noteId, string from, string to, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(noteId);
        ArgumentException.ThrowIfNullOrWhiteSpace(from);
        ArgumentException.ThrowIfNullOrWhiteSpace(to);

        return WriteNoteAsync(noteId, async (conn, tx, ct) =>
        {
            var stored = await ReadStoredAsync(conn, tx, noteId, ct).ConfigureAwait(false);
            if (stored is null || await IsNoteHeldAsync(conn, tx, noteId, ct).ConfigureAwait(false))
                return new NoteCommitResult(NoteCommitOutcome.NotFound, 0);

            var tags = (stored.Note.Tags ?? []).ToList();
            var at = tags.FindIndex(t => string.Equals(t, from, StringComparison.OrdinalIgnoreCase));
            if (at >= 0)
            {
                var existing = tags.FindIndex(t => string.Equals(t, to, StringComparison.OrdinalIgnoreCase));
                if (existing >= 0 && existing != at)
                    tags.RemoveAt(at);
                else
                    tags[at] = to;

                stored.Note.Tags = tags;
                stored.Note.ModifiedAt = DateTime.UtcNow;
                await WriteStoredAsync(conn, tx, noteId, stored, ct).ConfigureAwait(false);
                await NotifyNoteWrittenAsync(conn, tx, stored, null, ct).ConfigureAwait(false);
            }

            return new NoteCommitResult(NoteCommitOutcome.Applied, stored.Note.Ver);
        }, result => result.Outcome == NoteCommitOutcome.Applied ? (NoteChangeKind.Metadata, noteId, result.Ver) : null, cancellationToken);
    }

    public Task<NoteCommitResult> PutAsync(Note note, CancellationToken cancellationToken = default) =>
        PutCoreAsync(note, null, cancellationToken);

    public Task<NoteCommitResult> PutIfUnchangedAsync(Note note, long expectedVer, CancellationToken cancellationToken = default) =>
        PutCoreAsync(note, expectedVer, cancellationToken);

    private Task<NoteCommitResult> PutCoreAsync(Note note, long? expectedVer, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(note);

        return WriteNoteAsync(note.NoteId, async (conn, tx, ct) =>
        {
            // Read with its blocks, so a note that cannot be read is refused and not written over.
            var existing = await ReadStoredAsync(conn, tx, note.NoteId, ct).ConfigureAwait(false);
            if (existing is not null)
                await FillBlocksAsync(conn, tx, note.NoteId, existing, ct).ConfigureAwait(false);
            var stored = existing?.Note;

            // Writing over a held note would bring a deleted note back with content nobody deleted.
            if (await IsNoteHeldAsync(conn, tx, note.NoteId, ct).ConfigureAwait(false))
                return new NoteCommitResult(NoteCommitOutcome.NotFound, stored?.Ver ?? 0);
            if (expectedVer is { } expected && (stored?.Ver ?? 0) != expected)
                return new NoteCommitResult(NoteCommitOutcome.Stale, stored?.Ver ?? 0);

            // Never resets so an old edit token cannot match new content.
            note.Ver = (stored?.Ver ?? 0) + 1;
            note.ModifiedAt = DateTime.UtcNow;
            if (stored is not null)
                note.CreatedAt = stored.CreatedAt;
            else if (note.CreatedAt == default)
                note.CreatedAt = DateTime.UtcNow;

            await AssignNoteSidAsync(conn, tx, note, stored, ct).ConfigureAwait(false);
            BlockSids.Repair(note.Blocks, _sids);

            await WriteWholeAsync(conn, tx, note.NoteId, note, ct).ConfigureAwait(false);
            await EnsureIndexedAsync(conn, tx, note.NoteId, ct).ConfigureAwait(false);
            await NotifyNoteWrittenAsync(conn, tx, note, ct).ConfigureAwait(false);

            HintNote(note.NoteId);
            return new NoteCommitResult(NoteCommitOutcome.Applied, note.Ver);
        }, result => result.Outcome == NoteCommitOutcome.Applied ? (NoteChangeKind.Content, note.NoteId, result.Ver) : null, cancellationToken);
    }

    /// <summary>An existing note keeps its sid. Others are minted inside the transaction so two new notes never share one.</summary>
    private async Task AssignNoteSidAsync(SqliteConnection conn, SqliteTransaction tx, Note note, Note? stored, CancellationToken ct)
    {
        if (stored is not null && Sid.IsWellFormedNoteSid(stored.Sid))
        {
            note.Sid = stored.Sid;
            return;
        }

        var taken = await ReadNoteSidsAsync(conn, tx, note.NoteId, ct).ConfigureAwait(false);
        if (!Sid.IsWellFormedNoteSid(note.Sid) || taken.Contains(note.Sid))
            note.Sid = _sids.NextNoteSid(taken);
    }

    /// <summary>Read from the stored rows because loading notes would parse every block for one field.</summary>
    private static async Task<HashSet<string>> ReadNoteSidsAsync(SqliteConnection conn, SqliteTransaction tx, string exceptNoteId, CancellationToken ct)
    {
        var sids = new HashSet<string>(StringComparer.Ordinal);

        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        // The folder rows share the note_ prefix so the underscore is matched literally.
        cmd.CommandText =
            @"SELECT COALESCE(json_extract(Value, '$.Sid'), json_extract(Value, '$.sid'))
              FROM Storage
              WHERE Key LIKE 'note\_%' ESCAPE '\'
                AND Key NOT LIKE 'note\_folder\_%' ESCAPE '\'
                AND Key <> $self";
        cmd.Parameters.AddWithValue("$self", NoteKey(exceptNoteId));

        await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
        while (await reader.ReadAsync(ct).ConfigureAwait(false))
        {
            if (!await reader.IsDBNullAsync(0, ct).ConfigureAwait(false) && reader.GetString(0) is { Length: > 0 } sid)
                sids.Add(sid);
        }

        return sids;
    }

    /// <summary>Leaves ModifiedAt and Ver as the caller set them because a backfill is not an edit.</summary>
    internal Task WriteMigratedAsync(Note note, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(note);

        return WriteNoteAsync(note.NoteId, async (conn, tx, ct) =>
        {
            await WriteWholeAsync(conn, tx, note.NoteId, note, ct).ConfigureAwait(false);
            await EnsureIndexedAsync(conn, tx, note.NoteId, ct).ConfigureAwait(false);
            await NotifyNoteWrittenAsync(conn, tx, note, ct).ConfigureAwait(false);
            return true;
        }, cancellationToken);
    }

    public async Task<bool> DeleteAsync(string noteId, CancellationToken cancellationToken = default)
    {
        NoteDestruction? destruction = null;
        var deleted = await WriteNoteAsync(noteId, async (conn, tx, ct) =>
        {
            // A held note is refused because a hard delete would destroy what recovery returns.
            if (await IsNoteHeldAsync(conn, tx, noteId, ct).ConfigureAwait(false))
                return false;

            destruction = await DestroyNoteRowsAsync(conn, tx, _participant, [noteId], null, ct).ConfigureAwait(false);
            foreach (var destroyedId in destruction.Destroyed)
                HintNote(destroyedId);
            return true;
        }, deleted => deleted ? (NoteChangeKind.Deleted, noteId, 0) : null, cancellationToken).ConfigureAwait(false);

        if (destruction is { Expanded: true })
        {
            AnnounceExpandedDestruction(destruction);
            Raise(NoteChangeKind.Library, null, 0);
        }

        return deleted;
    }

    private static async Task EnsureIndexedAsync(SqliteConnection conn, SqliteTransaction tx, string noteId, CancellationToken ct)
    {
        var index = await ReadValueAsync<List<string>>(conn, tx, IndexKey, ct).ConfigureAwait(false) ?? new List<string>();
        if (index.Contains(noteId))
            return;

        index.Add(noteId);
        await WriteValueAsync(conn, tx, IndexKey, index, ct).ConfigureAwait(false);
    }

    private static async Task<T?> ReadValueAsync<T>(SqliteConnection conn, SqliteTransaction? tx, string key, CancellationToken ct)
    {
        var (_, value) = await StorageJson.ReadAsync<T>(conn, tx, key, ct).ConfigureAwait(false);
        return value;
    }

    private static Task WriteValueAsync<T>(SqliteConnection conn, SqliteTransaction tx, string key, T value, CancellationToken ct) =>
        StorageJson.WriteAsync(conn, tx, key, StorageJson.ToBytes(value), ct);

    private async Task<T> WriteNoteAsync<T>(string noteId, Func<SqliteConnection, SqliteTransaction, CancellationToken, Task<T>> write, CancellationToken cancellationToken)
    {
        var result = await WriteAsync(write, cancellationToken).ConfigureAwait(false);
        NotesChanged?.Invoke(noteId);
        return result;
    }

    /// <summary>A write to one note that also raises Changed when the result says it changed something.</summary>
    private async Task<T> WriteNoteAsync<T>(
        string noteId,
        Func<SqliteConnection, SqliteTransaction, CancellationToken, Task<T>> write,
        Func<T, (NoteChangeKind Kind, string? NoteId, long Ver)?> changed,
        CancellationToken cancellationToken)
    {
        var result = await WriteNoteAsync(noteId, write, cancellationToken).ConfigureAwait(false);
        if (changed(result) is { } change)
            Raise(change.Kind, change.NoteId, change.Ver);
        return result;
    }

    /// <summary>A write that raises Changed when the result says it changed something.</summary>
    private async Task<T> WriteAsync<T>(
        Func<SqliteConnection, SqliteTransaction, CancellationToken, Task<T>> write,
        Func<T, (NoteChangeKind Kind, string? NoteId, long Ver)?> changed,
        CancellationToken cancellationToken)
    {
        var result = await WriteAsync(write, cancellationToken).ConfigureAwait(false);
        if (changed(result) is { } change)
            Raise(change.Kind, change.NoteId, change.Ver);
        return result;
    }

    private async Task<T> WriteAsync<T>(Func<SqliteConnection, SqliteTransaction, CancellationToken, Task<T>> write, CancellationToken cancellationToken)
    {
        await InitializeAsync(cancellationToken).ConfigureAwait(false);
        await _writeGate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            var writer = _writer ?? throw new InvalidOperationException("Note commit store writer connection is not available.");
            await using var tx = (SqliteTransaction)await writer.BeginTransactionAsync(cancellationToken).ConfigureAwait(false);
            try
            {
                var result = await write(writer, tx, cancellationToken).ConfigureAwait(false);
                await tx.CommitAsync(cancellationToken).ConfigureAwait(false);
                foreach (var (kind, id) in _pendingHints)
                    _hints.TryChanged(kind, id);
                return result;
            }
            catch
            {
                await tx.RollbackAsync(CancellationToken.None).ConfigureAwait(false);
                throw;
            }
        }
        finally
        {
            _pendingHints.Clear();
            _writeGate.Release();
        }
    }

    private void HintNote(string noteId) => Hint(NoteSyncAdapter.KindName, noteId);

    private void HintFolders() => Hint(NoteFolderSyncAdapter.KindName, null);

    private void Hint(string kind, string? id)
    {
        if (_hints is not null)
            _pendingHints.Add((kind, id));
    }

    public async ValueTask DisposeAsync()
    {
        if (_writer is not null)
        {
            await _writer.DisposeAsync().ConfigureAwait(false);
            _writer = null;
        }

        _writeGate.Dispose();
        _initGate.Dispose();
    }

    internal sealed record NoteCommitMark(string RequestId, long Ver);
}
