using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Tests.Flashcards;
using Mnemo.Infrastructure.Tests.Notes;
using Mnemo.Sync;

namespace Mnemo.Infrastructure.Tests.Databases;

/// <summary>Records the changes the stores announce, in the order they arrive.</summary>
internal sealed class RecordingHints : ISyncChangeHints
{
    private readonly object _gate = new();
    private readonly List<(string Kind, string? Id)> _seen = [];

    public IReadOnlyList<(string Kind, string? Id)> Seen
    {
        get
        {
            lock (_gate)
                return [.. _seen];
        }
    }

    public void Clear()
    {
        lock (_gate)
            _seen.Clear();
    }

    public void Changed(string kind, string? entityId = null)
    {
        lock (_gate)
            _seen.Add((kind, entityId));
    }
}

/// <summary>
/// A note store over a real SQLite file in a scratch folder that records the changes it announces. A mock would prove
/// nothing about transactions.
/// </summary>
internal sealed class NoteStoreKit : IAsyncDisposable
{
    private readonly string _directory;

    public NoteStoreKit(Mnemo.Core.Identity.SidGenerator? sids = null, IChangeOriginAccessor? origin = null, bool blockRows = false)
    {
        _directory = Path.Combine(Path.GetTempPath(), "mnemo-db-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(_directory);
        DatabasePath = Path.Combine(_directory, "mnemo.db");
        Logger = new RecordingLogger();
        Hints = new RecordingHints();
        Notes = new NoteCommitStore(Logger, DatabasePath, sids, Hints, blockRows: blockRows);
        Time = new TestTimeProvider(new DateTimeOffset(2026, 12, 2, 8, 0, 0, TimeSpan.Zero));
        Databases = new DatabaseStore(Notes, Logger, Time, origin);
        Notes.Changed += (_, change) => Changes.Add(change);
        Notes.NotesChanged += id => NotesChangedIds.Add(id);
    }

    public string DatabasePath { get; }

    public RecordingLogger Logger { get; }

    public RecordingHints Hints { get; }

    public NoteCommitStore Notes { get; }

    public TestTimeProvider Time { get; }

    public DatabaseStore Databases { get; }

    public List<NoteChange> Changes { get; } = [];

    public List<string> NotesChangedIds { get; } = [];

    public static Note NewNote(string? id = null, string title = "Note", string? folderId = null) =>
        new() { NoteId = id ?? Guid.NewGuid().ToString(), Title = title, FolderId = folderId };

    public static Block DatabaseBlock(string id, List<Block>? children = null) => new()
    {
        Type = BlockType.Database,
        Payload = new DatabasePayload(id),
        Spans = [InlineSpan.Plain(string.Empty)],
        Children = children,
    };

    /// <summary>Every stored note row by id, read straight from the key and value table.</summary>
    public async Task<Dictionary<string, Note>> StoredNotesAsync()
    {
        await Notes.InitializeAsync();
        var notes = new Dictionary<string, Note>(StringComparer.Ordinal);
        await using var connection = new SqliteConnection($"Data Source={DatabasePath}");
        await connection.OpenAsync();
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = @"SELECT Value FROM Storage WHERE Key LIKE 'note\_%' ESCAPE '\' AND Key NOT LIKE 'note\_folder\_%' ESCAPE '\' AND Key <> 'notes_trash'";
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
            // Parsed like the store does so a note saved as block rows reads too. Its Blocks stay null.
            var note = NoteRecord.Parse(System.Text.Encoding.UTF8.GetBytes(reader.GetString(0)))?.Note;
            if (note is not null)
                notes[note.NoteId] = note;
        }

        return notes;
    }

    public async Task<List<string>> IndexAsync()
    {
        await Notes.InitializeAsync();
        await using var connection = new SqliteConnection($"Data Source={DatabasePath}");
        await connection.OpenAsync();
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = "SELECT Value FROM Storage WHERE Key = 'notes_index'";
        return await cmd.ExecuteScalarAsync() is string json
            ? System.Text.Json.JsonSerializer.Deserialize<List<string>>(json) ?? []
            : [];
    }

    public async Task<long> ScalarAsync(string sql, params (string Name, object Value)[] parameters)
    {
        await Notes.InitializeAsync();
        await using var connection = new SqliteConnection($"Data Source={DatabasePath}");
        await connection.OpenAsync();
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = sql;
        foreach (var (name, value) in parameters)
            cmd.Parameters.AddWithValue(name, value);
        return Convert.ToInt64(await cmd.ExecuteScalarAsync() ?? 0L);
    }

    public async Task ExecAsync(string sql, params (string Name, object Value)[] parameters)
    {
        await Notes.InitializeAsync();
        await using var connection = new SqliteConnection($"Data Source={DatabasePath}");
        await connection.OpenAsync();
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = sql;
        foreach (var (name, value) in parameters)
            cmd.Parameters.AddWithValue(name, value);
        await cmd.ExecuteNonQueryAsync();
    }

    /// <summary>The text of the first column of the first row, or null when there is no row or the value is null.</summary>
    public async Task<string?> TextAsync(string sql, params (string Name, object Value)[] parameters)
    {
        await Notes.InitializeAsync();
        await using var connection = new SqliteConnection($"Data Source={DatabasePath}");
        await connection.OpenAsync();
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = sql;
        foreach (var (name, value) in parameters)
            cmd.Parameters.AddWithValue(name, value);
        var result = await cmd.ExecuteScalarAsync();
        return result is null or DBNull ? null : Convert.ToString(result, System.Globalization.CultureInfo.InvariantCulture);
    }

    public static DatabaseRecord NewDatabase(string hostNoteId, string? id = null, string title = "Tasks") =>
        new(
            id ?? Guid.NewGuid().ToString(),
            hostNoteId,
            DatabaseNames.PlacementPage,
            title,
            DatabaseSchemaCodec.DecodeProperties("""[{"id":"title","name":"Name","type":"title","config":{}},{"id":"k3m9x2ab","name":"Status","type":"status","config":{"options":[{"id":"opt11111","name":"Todo","color":"grey","group":"todo"}],"default":"opt11111"}}]"""),
            DatabaseSchemaCodec.DecodeViews("""[{"id":"p8w2n5qr","name":"Table","layout":"table","order":"i","filters":[],"sorts":[],"group":null,"visible":["title","k3m9x2ab"],"widths":{"title":280},"openIn":"peek","ownerBlockId":null}]"""),
            default,
            default);

    public static List<NewRow> NewRows(int count, string prefix = "row") =>
        Enumerable.Range(0, count).Select(i => new NewRow(NewNote($"{prefix}-{i}", $"Row {i}"))).ToList();

    public async ValueTask DisposeAsync()
    {
        await Notes.DisposeAsync();
        SqliteTestPools.ClearPoolFor(DatabasePath);
        try
        {
            Directory.Delete(_directory, recursive: true);
        }
        catch (IOException)
        {
            // A scratch folder that outlives the run does not fail the test.
        }
    }
}

/// <summary>Reports on the caller's thread. <see cref="Progress{T}"/> posts to another one.</summary>
internal sealed class SynchronousProgress(Action<int> report) : IProgress<int>
{
    public void Report(int value) => report(value);
}
