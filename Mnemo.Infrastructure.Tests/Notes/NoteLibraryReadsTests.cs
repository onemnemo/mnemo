using System.Text.Json;
using Mnemo.Core.Identity;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Notes.Persistence;

namespace Mnemo.Infrastructure.Tests.Notes;

/// <summary>The note list and the store's memory of every note match a whole load after each kind of write.</summary>
public sealed class NoteLibraryReadsTests
{
    private static Block Text(string text) => new() { Type = BlockType.Text, Spans = [InlineSpan.Plain(text)] };

    private static Block DatabaseBlock(string id) =>
        new() { Type = BlockType.Database, Payload = new DatabasePayload(id), Spans = [InlineSpan.Plain("")] };

    /// <summary>
    /// Offers every stored sid before a free one. If the store forgot a note, a new note would get a used sid.
    /// </summary>
    private sealed class HostileSids
    {
        private readonly Queue<string> _offers = new();

        public HostileSids() => Generator = new SidGenerator(length =>
            _offers.TryDequeue(out var offer) ? offer : string.Concat(Random.Shared.GetItems(Sid.Alphabet.AsSpan(), length)));

        public SidGenerator Generator { get; }

        public void Offer(IEnumerable<string> sids)
        {
            _offers.Clear();
            foreach (var sid in sids)
                _offers.Enqueue(sid);
        }

        public void Stop() => _offers.Clear();
    }

    private static async Task AssertFreshAsync(NoteSidMigrationHarness h, HostileSids sids, string step)
    {
        var whole = (await h.Notes.GetAllNotesAsync()).ToList();
        Assert.True(
            whole.Select(note => JsonSerializer.Serialize(NoteSummary.FromNote(note)))
                .SequenceEqual((await h.Notes.GetAllNoteSummariesAsync()).Select(summary => JsonSerializer.Serialize(summary))),
            $"The list differs after: {step}");

        foreach (var folderId in new[] { null, "", "f1", "f2", "unknown" })
        {
            var expected = whole.Where(note => (note.FolderId ?? "") == (folderId ?? "")).Select(note => note.Order).DefaultIfEmpty(-1).Max() + 1;
            Assert.True(expected == await h.Notes.GetNextNoteOrderAsync(folderId), $"The next order in '{folderId}' differs after: {step}");
        }

        var taken = await StoredSidsAsync(h);
        sids.Offer(taken);
        var probe = new Note { Title = "probe" };
        Assert.Equal(NoteCommitOutcome.Applied, (await h.Store.PutAsync(probe)).Outcome);
        sids.Stop();
        Assert.True(!taken.Contains(probe.Sid), $"A used sid was given out after: {step}");
        await h.Store.DeleteAsync(probe.NoteId);
    }

    private static async Task<List<string>> StoredSidsAsync(NoteSidMigrationHarness h)
    {
        await using var connection = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={h.DatabasePath};Pooling=False");
        await connection.OpenAsync();
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = "SELECT json_extract(Value, '$.Sid') FROM Storage WHERE Key LIKE 'note\\_%' ESCAPE '\\' AND json_valid(Value)";
        await using var reader = await cmd.ExecuteReaderAsync();
        var sids = new List<string>();
        while (await reader.ReadAsync())
            sids.Add(reader.GetString(0));
        return sids;
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Every_write_path_leaves_the_list_the_next_order_and_the_sids_right(bool blockRows)
    {
        var sids = new HostileSids();
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows, sids.Generator);
        var databases = new DatabaseStore(h.Store, h.Logger);
        await databases.InitializeAsync();
        await using var other = new NoteCommitStore(h.Logger, h.DatabasePath, blockRows: blockRows);
        foreach (var folder in new[] { "f1", "f2" })
            Assert.True((await h.Folders.SaveFolderAsync(new NoteFolder { FolderId = folder, Name = folder })).IsSuccess);

        async Task Step(string name, Func<Task> act)
        {
            await act();
            await AssertFreshAsync(h, sids, name);
        }

        async Task PutAsync(string id, string? folderId, int order, params Block[] blocks) =>
            Assert.Equal(NoteCommitOutcome.Applied, (await h.Store.PutAsync(new Note { NoteId = id, Title = id, FolderId = folderId, Order = order, Blocks = [.. blocks] })).Outcome);

        await AssertFreshAsync(h, sids, "nothing");
        await Step("create", async () =>
        {
            await PutAsync("a", null, 4, Text("a"));
            await PutAsync("b", "f1", 7, Text("b"), Text("c"));
            await PutAsync("c", "f1", 9);
            await PutAsync("d", "f2", 2, Text(" "));
        });
        await Step("edit", async () => Assert.Equal(NoteCommitOutcome.Applied, (await h.Store.CommitAsync("a", [Text("edited"), Text("more")], 1, "r1")).Outcome));
        await Step("rename", () => h.Store.RenameAsync("a", "Renamed"));
        await Step("tag", () => h.Store.EditTagsAsync("a", ["one"], []));
        await Step("tag everywhere", () => h.Store.RenameTagEverywhereAsync("one", "two"));
        await Step("move", async () =>
        {
            var c = (await h.Notes.GetNoteAsync("c"))!;
            await h.Store.UpdateMetadataAsync("c", NoteMetadata.FromNote(c) with { FolderId = null, Order = 30 });
        });
        await Step("trash", () => h.Store.CaptureNoteAsync("c", "e1"));
        await Step("restore", () => h.Store.RestoreNoteAsync("e1"));
        await Step("purge", async () =>
        {
            await h.Store.CaptureNoteAsync("c", "e2");
            await h.Store.PurgeNoteAsync("e2");
        });
        await Step("folder trash", () => h.FolderTrash.CaptureAsync("f1", "e3"));
        await Step("folder restore", () => h.FolderTrash.RestoreAsync("e3", null));
        await Step("folder purge on its own connection", async () =>
        {
            await h.FolderTrash.CaptureAsync("f2", "e4");
            await h.FolderTrash.PurgeAsync("e4");
        });
        await Step("a note another connection adds", () => other.PutAsync(new Note { NoteId = "foreign", Title = "Foreign", FolderId = "f1", Order = 50 }));
        await Step("a note another connection deletes", () => other.DeleteAsync("foreign"));
        await Step("shared import", () => h.Store.WriteSharedAsync(write => write.CreateNotesAsync(
            [.. Enumerable.Range(0, 20).Select(i => new Note { NoteId = $"i{i}", Title = $"i{i}", FolderId = "f1", Order = 60 + i })])));
        await Step("a rolled back import", () => Assert.ThrowsAsync<InvalidOperationException>(() => h.Store.WriteSharedAsync<bool>(async write =>
        {
            await write.CreateNotesAsync([new Note { NoteId = "undone", FolderId = "f1", Order = 500 }]);
            await write.PlaceNotesAsync([("i3", "a", null)]);
            throw new InvalidOperationException("undo");
        })));
        await Step("placing", () => h.Store.WriteSharedAsync(write => write.PlaceNotesAsync([("i19", "a", null)])));
        await Step("create a database", async () =>
        {
            var record = new DatabaseRecord("db-1", "host", DatabaseNames.PlacementPage, "", [], [], default, default);
            var host = new Note { NoteId = "host", Title = "Host", FolderId = "f1", Order = 90, Blocks = [DatabaseBlock("db-1")] };
            Assert.True((await databases.CreateAsync(record, host, [new NewRow(new Note { NoteId = "r0" }), new NewRow(new Note { NoteId = "r1" })])).IsSuccess);
        });
        await Step("create a row", async () => Assert.True((await databases.CreateRowsAsync("db-1", [new NewRow(new Note { NoteId = "r2" })], null, null, null)).IsSuccess));
        await Step("duplicate a row", async () => Assert.True((await databases.CopyRowAsync("db-1", "r1")).IsSuccess));
        await Step("duplicate a page with its database", async () => Assert.NotNull(await databases.CopyNoteAsync("host", "Copy", 120)));
        await Step("trash a row", () => h.Store.CaptureNoteAsync("r0", "e5"));
        await Step("trash a database", () => h.Store.CaptureNoteAsync("host", "e6"));
        await Step("restore a database", () => h.Store.RestoreNoteAsync("e6"));
        await Step("purge a database with its rows", async () =>
        {
            await h.Store.CaptureNoteAsync("host", "e7");
            await h.Store.PurgeNoteAsync("e7");
            Assert.Null(await h.Notes.GetNoteAsync("r1"));
        });
        await Step("hard delete", () => h.Store.DeleteAsync("a"));
        Assert.Empty(h.Logger.Errors);
    }

    [Fact]
    public async Task A_note_that_does_not_parse_is_left_out_of_the_list_and_does_not_stop_a_create()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        await h.Store.PutAsync(new Note { NoteId = "fine", Title = "Fine" });
        await SaveRawAsync(h, "text", "not json");
        await SaveRawAsync(h, "blocks", """{"NoteId":"blocks","Title":"Blocks","Blocks":7}""");
        await SaveRawAsync(h, "nulls", """{"NoteId":"nulls","Sid":null,"Title":null,"Tags":null,"Content":null,"Blocks":null}""");

        var list = (await h.Notes.GetAllNoteSummariesAsync()).ToDictionary(summary => summary.NoteId);

        Assert.Equal(["fine", "nulls"], list.Keys.Order());
        Assert.Equal((string.Empty, string.Empty, true), (list["nulls"].Title, list["nulls"].Sid, list["nulls"].IsEmpty));
        Assert.Empty(list["nulls"].Tags);
        await h.Store.RenameAsync("nulls", "Named");
        Assert.True((await h.Notes.SaveNoteAsync(new Note { Title = "New" })).IsSuccess);
        Assert.Equal(1, await h.Notes.GetNextNoteOrderAsync(null));
    }

    [Fact]
    public async Task A_library_read_in_many_batches_is_whole()
    {
        var sids = new HostileSids();
        await using var h = await NoteSidMigrationHarness.CreateAsync(sids: sids.Generator);
        var longText = new string('x', 5 * 1024 * 1024);
        await h.Store.WriteSharedAsync(write => write.CreateNotesAsync([.. Enumerable.Range(0, 700).Select(i => new Note
        {
            NoteId = $"n{i:D3}", Title = $"Note {i}", Order = i, Blocks = [Text(i is 40 or 300 ? longText : $"body {i}")],
        })]));
        await SaveRawAsync(h, "m", "not json");

        await AssertFreshAsync(h, sids, "a large import");
        Assert.Equal(700, (await h.Notes.GetAllNoteSummariesAsync()).Count);

        // A store that has just opened knows no note yet.
        await using var opened = new NoteCommitStore(h.Logger, h.DatabasePath, sids.Generator);
        Assert.Equal(700, await opened.NextOrderAsync(null));
        var taken = (await h.Notes.GetAllNoteSummariesAsync()).Select(note => note.Sid).ToList();
        sids.Offer(taken);
        var added = new Note { Title = "added" };
        await opened.PutAsync(added);
        Assert.DoesNotContain(added.Sid, taken);
    }

    private static async Task SaveRawAsync(NoteSidMigrationHarness h, string noteId, string value)
    {
        await using var connection = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={h.DatabasePath};Pooling=False");
        await connection.OpenAsync();
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = "INSERT INTO Storage (Key, Value) VALUES ('note_' || $id, $value); UPDATE Storage SET Value = json_insert(Value, '$[#]', $id) WHERE Key = 'notes_index';";
        cmd.Parameters.AddWithValue("$id", noteId);
        cmd.Parameters.AddWithValue("$value", value);
        await cmd.ExecuteNonQueryAsync();
    }
}
