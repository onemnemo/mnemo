using System.Text.Json;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Models.Mindmap;
using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Services.Library;
using Mnemo.Infrastructure.Services.Mindmap;
using Mnemo.Infrastructure.Services.Mindmap.Persistence;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Services.Trash;
using Mnemo.Infrastructure.Tests.Widgets;

namespace Mnemo.Infrastructure.Tests.Library;

/// <summary>
/// A database in the layout before the shared tree: folders in the note key and value rows,
/// <c>FlashcardFolders</c> and <c>MindmapFolders</c>, and decks that carry a foreign key to the deck
/// folders. Built by letting every real store create its tables, then putting the old shape back.
/// </summary>
internal sealed class OldLayoutProfile : IAsyncDisposable
{
    private static readonly DateTimeOffset Stamp = new(2026, 1, 2, 3, 4, 5, TimeSpan.Zero);

    private readonly TestLogger _logger = new();
    private bool _presetSeeded;

    private OldLayoutProfile()
    {
        Directory = System.IO.Path.Combine(System.IO.Path.GetTempPath(), $"mnemo_library_old_{Guid.NewGuid():N}");
        System.IO.Directory.CreateDirectory(Directory);
        Path = System.IO.Path.Combine(Directory, "mnemo.db");
        Storage = new SqliteStorageProvider(_logger, Path);
        Flashcards = new FlashcardStore(_logger, Path);
        Maps = new MindmapStore(_logger, Path);
        Notes = new NoteCommitStore(_logger, Path);
        TrashDatabase = new TrashDatabase(_logger, Path);
    }

    public string Directory { get; }

    public string Path { get; }

    public SqliteStorageProvider Storage { get; }

    public FlashcardStore Flashcards { get; }

    public MindmapStore Maps { get; }

    public NoteCommitStore Notes { get; }

    public TrashDatabase TrashDatabase { get; }

    public TestLogger Logger => _logger;

    /// <param name="oldLayout">False leaves the database the way a fresh profile of this build looks.</param>
    public static async Task<OldLayoutProfile> CreateAsync(bool oldLayout = true)
    {
        var profile = new OldLayoutProfile();
        await profile.Storage.SaveAsync("__probe__", "x");
        await profile.Flashcards.InitializeAsync();
        await profile.Maps.InitializeAsync();
        await profile.Notes.InitializeAsync();
        await profile.TrashDatabase.InitializeAsync();
        if (oldLayout)
            await profile.ApplyOldLayoutAsync();
        return profile;
    }

    public LibraryMigrator Migrator() => new(_logger, Path);

    public async Task<string?> TextAsync(string sql, params (string Name, object? Value)[] parameters) =>
        await ScalarAsync(sql, parameters) as string;

    public async Task<long> CountAsync(string sql, params (string Name, object? Value)[] parameters) =>
        Convert.ToInt64(await ScalarAsync(sql, parameters) ?? 0L);

    public async Task<bool> TableExistsAsync(string table) =>
        await CountAsync("SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = $n;", ("$n", table)) > 0;

    public async Task ExecAsync(string sql, params (string Name, object? Value)[] parameters)
    {
        await using var connection = await OpenAsync();
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = sql;
        foreach (var (name, value) in parameters)
            cmd.Parameters.AddWithValue(name, value ?? DBNull.Value);
        await cmd.ExecuteNonQueryAsync();
    }

    public async Task<object?> ScalarAsync(string sql, params (string Name, object? Value)[] parameters)
    {
        await using var connection = await OpenAsync();
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = sql;
        foreach (var (name, value) in parameters)
            cmd.Parameters.AddWithValue(name, value ?? DBNull.Value);
        return await cmd.ExecuteScalarAsync();
    }

    public async Task<List<string>> ListAsync(string sql, params (string Name, object? Value)[] parameters)
    {
        await using var connection = await OpenAsync();
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = sql;
        foreach (var (name, value) in parameters)
            cmd.Parameters.AddWithValue(name, value ?? DBNull.Value);
        var values = new List<string>();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
            values.Add(reader.IsDBNull(0) ? "(null)" : Convert.ToString(reader.GetValue(0)) ?? string.Empty);
        return values;
    }

    // ---- Folders -----------------------------------------------------------------------------

    public async Task NoteFolderAsync(string id, string name, string? parentId = null, int order = 0, string? heldBy = null)
    {
        await WriteKeyAsync($"note_folder_{id}", new NoteFolder { FolderId = id, Name = name, ParentId = parentId, Order = order });
        var index = await ReadKeyAsync<List<string>>("note_folders_index") ?? [];
        index.Add(id);
        await WriteKeyAsync("note_folders_index", index);

        if (heldBy is not null)
        {
            var held = await ReadKeyAsync<Dictionary<string, string>>("note_folders_trash") ?? [];
            held[id] = heldBy;
            await WriteKeyAsync("note_folders_trash", held);
        }
    }

    public Task DeckFolderAsync(string id, string name, string? parentId = null, int order = 0, string? heldBy = null) =>
        ExecAsync(
            """
            INSERT INTO FlashcardFolders (Id, ParentId, Name, SortOrder, CreatedAt, UpdatedAt, TrashId)
            VALUES ($id, $parent, $name, $order, $at, $at, $trash);
            """,
            ("$id", id), ("$parent", parentId), ("$name", name), ("$order", order), ("$at", Stamp.ToString("O")), ("$trash", heldBy));

    public Task MapFolderAsync(string id, string name, string? parentId = null, int order = 0, string? heldBy = null) =>
        ExecAsync(
            "INSERT INTO MindmapFolders (Id, ParentId, Name, SortOrder, TrashId) VALUES ($id, $parent, $name, $order, $trash);",
            ("$id", id), ("$parent", parentId), ("$name", name), ("$order", order), ("$trash", heldBy));

    // ---- Items -------------------------------------------------------------------------------

    public async Task NoteAsync(string id, string title, string? folderId, string? heldBy = null)
    {
        await WriteKeyAsync($"note_{id}", new Note { NoteId = id, Title = title, FolderId = folderId });
        var index = await ReadKeyAsync<List<string>>("notes_index") ?? [];
        index.Add(id);
        await WriteKeyAsync("notes_index", index);

        if (heldBy is not null)
        {
            var held = await ReadKeyAsync<Dictionary<string, string>>("notes_trash") ?? [];
            held[id] = heldBy;
            await WriteKeyAsync("notes_trash", held);
        }
    }

    /// <summary>A deck with one fact, <paramref name="cards"/> cards made from it, a schedule for each and a review for the first.</summary>
    public async Task DeckAsync(string id, string? folderId, string? heldBy = null, int cards = 0)
    {
        if (!_presetSeeded)
        {
            await Flashcards.WriteAsync((conn, tx, ct) =>
                new PresetRepository().UpsertAsync(conn, tx, FlashcardPreset.CreateStandard(Stamp), ct));
            _presetSeeded = true;
        }

        var at = Stamp.ToString("O");
        await ExecAsync(
            """
            INSERT INTO FlashcardDecks (Id, FolderId, PresetId, Name, TagsJson, SortOrder, CreatedAt, UpdatedAt, TrashId)
            VALUES ($id, $folder, $preset, $name, '[]', 0, $at, $at, $trash);
            """,
            ("$id", id), ("$folder", folderId), ("$preset", FlashcardPreset.StandardPresetId), ("$name", $"Deck {id}"), ("$at", at), ("$trash", heldBy));

        if (cards == 0)
            return;

        await ExecAsync(
            """
            INSERT INTO FlashcardFacts (Id, DeckId, TypeId, ValuesJson, MediaJson, TagsJson, IsFlagged, CreatedAt, UpdatedAt, TrashId)
            VALUES ($fact, $deck, 'basic', '{}', '{}', '[]', 0, $at, $at, $trash);
            """,
            ("$fact", $"fact-{id}"), ("$deck", id), ("$at", at), ("$trash", heldBy));

        for (var i = 0; i < cards; i++)
        {
            var cardId = $"card-{id}-{i}";
            await ExecAsync(
                """
                INSERT INTO FlashcardCards (Id, DeckId, Type, Front, Back, TagsJson, State, IsFlagged, AttachmentsJson, CreatedAt, UpdatedAt, FactId, LayoutKey, TrashId)
                VALUES ($card, $deck, 0, 'Q', 'A', '[]', 0, 0, '[]', $at, $at, $fact, $layout, $trash);
                INSERT INTO FlashcardScheduling (CardId, DueDate, Reps, Lapses, FsrsState, LearningStepIndex) VALUES ($card, $at, 3, 1, 2, 0);
                """,
                ("$card", cardId), ("$deck", id), ("$fact", $"fact-{id}"), ("$layout", $"l{i}"), ("$at", at), ("$trash", heldBy));
        }

        await ExecAsync(
            """
            INSERT INTO FlashcardReviews (CardId, DeckId, SessionId, Grade, ReviewedAt, ElapsedDays, ScheduledDays, StateAfter)
            VALUES ($card, $deck, 's1', 3, $at, 1, 2, 2);
            """,
            ("$card", $"card-{id}-0"), ("$deck", id), ("$at", at));
    }

    /// <summary>Creates a map and files it, returning its id.</summary>
    public async Task<string> MapAsync(string title, string? folderId, string? heldBy = null)
    {
        var service = new MindmapDocumentService(Maps, _logger);
        var created = (await service.CreateAsync(title, [new MindmapNodeSpec { Text = "root" }])).Value!;
        await ExecAsync(
            "UPDATE Mindmaps SET FolderId = $folder, TrashId = $trash WHERE Id = $id;",
            ("$folder", folderId), ("$trash", heldBy), ("$id", created.Id));
        return created.Id;
    }

    public Task LedgerAsync(string entryId, string kind, string itemId, string title, string state = "held") =>
        ExecAsync(
            """
            INSERT INTO TrashEntries (Id, Kind, ItemId, Title, Origin, ContainedCount, BatchId, State, DeletedAt, ExpiresAt)
            VALUES ($id, $kind, $item, $title, NULL, 0, $id, $state, $at, $expires);
            """,
            ("$id", entryId), ("$kind", kind), ("$item", itemId), ("$title", title), ("$state", state),
            ("$at", Stamp.ToString("O")), ("$expires", Stamp.AddDays(3650).ToString("O")));

    // ---- Plumbing ----------------------------------------------------------------------------

    private async Task ApplyOldLayoutAsync()
    {
        await ExecAsync(
            """
            PRAGMA foreign_keys = OFF;
            CREATE TABLE FlashcardFolders (
                Id TEXT PRIMARY KEY,
                ParentId TEXT NULL REFERENCES FlashcardFolders(Id) ON DELETE CASCADE,
                Name TEXT NOT NULL,
                SortOrder INTEGER NOT NULL DEFAULT 0,
                CreatedAt TEXT NOT NULL,
                UpdatedAt TEXT NOT NULL,
                TrashId TEXT NULL
            );
            CREATE TABLE MindmapFolders (
                Id TEXT PRIMARY KEY,
                ParentId TEXT NULL REFERENCES MindmapFolders(Id) ON DELETE CASCADE,
                Name TEXT NOT NULL,
                SortOrder INTEGER NOT NULL DEFAULT 0,
                TrashId TEXT NULL
            );
            CREATE TABLE FlashcardDecks_old (
                Id TEXT PRIMARY KEY,
                FolderId TEXT NULL REFERENCES FlashcardFolders(Id) ON DELETE SET NULL,
                PresetId TEXT NOT NULL REFERENCES FlashcardPresets(Id),
                Name TEXT NOT NULL,
                Description TEXT NULL,
                TagsJson TEXT NOT NULL DEFAULT '[]',
                SortOrder INTEGER NOT NULL DEFAULT 0,
                LastStudied TEXT NULL,
                Icon TEXT NULL,
                CreatedAt TEXT NOT NULL,
                UpdatedAt TEXT NOT NULL,
                TrashId TEXT NULL
            );
            INSERT INTO FlashcardDecks_old SELECT * FROM FlashcardDecks;
            DROP TABLE FlashcardDecks;
            ALTER TABLE FlashcardDecks_old RENAME TO FlashcardDecks;
            CREATE INDEX IX_Decks_Trash ON FlashcardDecks(TrashId) WHERE TrashId IS NOT NULL;
            CREATE INDEX IX_Decks_Live ON FlashcardDecks(TrashId, SortOrder, Name);
            """);
    }

    private async Task<SqliteConnection> OpenAsync()
    {
        var connection = new SqliteConnection($"Data Source={Path}");
        await connection.OpenAsync();
        await using var pragma = connection.CreateCommand();
        pragma.CommandText = "PRAGMA busy_timeout=5000;";
        await pragma.ExecuteNonQueryAsync();
        return connection;
    }

    private async Task WriteKeyAsync<T>(string key, T value) =>
        await ExecAsync(
            "INSERT OR REPLACE INTO Storage (Key, Value) VALUES ($k, $v);",
            ("$k", key), ("$v", JsonSerializer.Serialize(value)));

    private async Task<T?> ReadKeyAsync<T>(string key) =>
        await TextAsync("SELECT Value FROM Storage WHERE Key = $k;", ("$k", key)) is { } json
            ? JsonSerializer.Deserialize<T>(json)
            : default;

    public async ValueTask DisposeAsync()
    {
        await TrashDatabase.DisposeAsync();
        await Notes.DisposeAsync();
        await Maps.DisposeAsync();
        await Flashcards.DisposeAsync();
        SqliteTestPools.ClearPoolFor(Path);
        try
        {
            System.IO.Directory.Delete(Directory, recursive: true);
        }
        catch (IOException)
        {
        }
    }
}
