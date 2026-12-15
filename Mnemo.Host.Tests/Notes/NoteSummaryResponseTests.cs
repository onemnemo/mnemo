using System.Text;
using System.Text.Json;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using LogLevel = Mnemo.Core.Enums.LogLevel;

namespace Mnemo.Host.Tests.Notes;

public sealed class NoteSummaryResponseTests
{
    private static readonly JsonSerializerOptions ResponseJson = new(JsonSerializerDefaults.Web);

    [Fact]
    public async Task The_list_serializes_to_the_same_bytes_as_loading_every_note_whole()
    {
        await using var h = await NotesReadHarness.CreateAsync();
        await SeedCorpusAsync(h);

        var fromWholeNotes = Serialize(
            (await h.Notes.GetAllNotesAsync()).Select(n => NoteSummaryDto.FromSummary(NoteSummary.FromNote(n))).ToList());
        var fromSummaries = Serialize(
            (await h.Notes.GetAllNoteSummariesAsync()).Select(NoteSummaryDto.FromSummary).ToList());

        Assert.Equal(
            Encoding.UTF8.GetString(fromWholeNotes),
            Encoding.UTF8.GetString(fromSummaries));
        Assert.Equal(fromWholeNotes, fromSummaries);
    }

    [Fact]
    public async Task A_timestamp_stored_without_a_kind_is_labelled_utc_rather_than_converted_to_it()
    {
        await using var h = await NotesReadHarness.CreateAsync();
        await h.SeedAsync(new Note
        {
            NoteId = "no-kind",
            Title = "No kind",
            CreatedAt = new DateTime(2025, 3, 4, 5, 6, 7, DateTimeKind.Unspecified),
            ModifiedAt = new DateTime(2025, 3, 4, 5, 6, 7, DateTimeKind.Unspecified),
        });

        var json = Encoding.UTF8.GetString(Serialize(
            (await h.Notes.GetAllNoteSummariesAsync()).Select(NoteSummaryDto.FromSummary).ToList()));

        Assert.Contains("\"createdAt\":\"2025-03-04T05:06:07Z\"", json, StringComparison.Ordinal);
        Assert.Contains("\"modifiedAt\":\"2025-03-04T05:06:07Z\"", json, StringComparison.Ordinal);
    }

    private static byte[] Serialize(IReadOnlyList<NoteSummaryDto> summaries) =>
        JsonSerializer.SerializeToUtf8Bytes(summaries, ResponseJson);

    private static async Task SeedCorpusAsync(NotesReadHarness h)
    {
        var shared = new DateTime(2025, 4, 1, 12, 0, 0, DateTimeKind.Utc);

        await h.SeedAsync(new Note
        {
            NoteId = "bare",
            Title = "Bare",
            CreatedAt = new DateTime(2023, 1, 2, 12, 0, 0, DateTimeKind.Utc),
            ModifiedAt = new DateTime(2023, 1, 2, 12, 0, 0, DateTimeKind.Utc),
        });

        await h.SeedAsync(new Note
        {
            NoteId = "decorated",
            Title = "Decorated",
            Sid = "n7k2",
            Ver = 41,
            FolderId = "folder-1",
            ParentNoteId = "parent-1",
            Order = 3,
            IsFavorite = true,
            Emoji = "*",
            Cover = "asset:cover-1",
            CoverCrop = """{"x":0,"y":0.1,"w":0.8,"h":0.6,"aspect":1.5}""",
            Tags = ["one", "two"],
            CreatedAt = new DateTime(2024, 8, 9, 12, 0, 0, DateTimeKind.Utc),
            ModifiedAt = new DateTime(2026, 2, 2, 12, 0, 0, DateTimeKind.Utc),
        });

        await h.SeedAsync(new Note
        {
            NoteId = "no-kind",
            Title = "Written without a kind",
            CreatedAt = new DateTime(2025, 7, 7, 7, 7, 7, DateTimeKind.Unspecified),
            ModifiedAt = new DateTime(2025, 7, 7, 7, 7, 7, DateTimeKind.Unspecified),
        });

        await h.SeedAsync(new Note
        {
            NoteId = "local",
            Title = "Written as local time",
            CreatedAt = new DateTime(2025, 9, 9, 9, 9, 9, DateTimeKind.Local),
            ModifiedAt = new DateTime(2025, 9, 9, 9, 9, 9, DateTimeKind.Local),
        });

        await h.SeedAsync(new Note { NoteId = "tied-a", Title = "Tied first", CreatedAt = shared, ModifiedAt = shared });
        await h.SeedAsync(new Note { NoteId = "tied-b", Title = "Tied second", CreatedAt = shared, ModifiedAt = shared });
    }

    private sealed class NotesReadHarness : IAsyncDisposable
    {
        private readonly string _dbPath;
        private readonly NoteCommitStore _store;
        private readonly SqliteStorageProvider _storage;

        private NotesReadHarness()
        {
            _dbPath = Path.Combine(Path.GetTempPath(), $"mnemo_host_notes_{Guid.NewGuid():N}.db");
            var logger = new SilentLogger();
            _storage = new SqliteStorageProvider(logger, _dbPath);
            _store = new NoteCommitStore(logger, _dbPath);
            Notes = new NoteService(_storage, _store, _store, _store);
        }

        public static async Task<NotesReadHarness> CreateAsync()
        {
            var harness = new NotesReadHarness();
            await new DatabaseStore(harness._store, new SilentLogger()).InitializeAsync();
            return harness;
        }

        public INoteService Notes { get; }

        public async Task SeedAsync(Note note)
        {
            await _storage.SaveAsync($"note_{note.NoteId}", note);

            var index = (await _storage.LoadAsync<List<string>>("notes_index")).Value ?? [];
            index.Add(note.NoteId);
            await _storage.SaveAsync("notes_index", index);
        }

        public async ValueTask DisposeAsync()
        {
            await _store.DisposeAsync();

            // Clears only this database pool since ClearAllPools is process wide.
            using (var scope = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={_dbPath}"))
                Microsoft.Data.Sqlite.SqliteConnection.ClearPool(scope);

            foreach (var suffix in new[] { "", "-wal", "-shm" })
            {
                try { File.Delete(_dbPath + suffix); }
                catch (IOException) { }
            }
        }

        private sealed class SilentLogger : ILoggerService
        {
            public void Log(LogLevel level, string category, string message, Exception? exception = null)
            {
            }
        }
    }
}
