using System.Text.Json.Nodes;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Sync.Tests;
using Mnemo.Sync;
using Mnemo.Infrastructure.Services.Sync.Adapters;
using Mnemo.Infrastructure.Tests.Notes;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Sync;

public sealed class NoteSyncAdapterTests
{
    private static readonly string Old = Hlc.Format(1000, 0, "a");
    private static readonly string New = Hlc.Format(2000, 0, "b");

    /// <summary>Supports only deletes and removes the note for good.</summary>
    private sealed class DeletingTrash : ITrashService
    {
        private readonly INoteService _notes;
        private readonly INoteFolderService _folders;

        public DeletingTrash(INoteService notes, INoteFolderService folders)
        {
            _notes = notes;
            _folders = folders;
        }

        public List<TrashDeleteRequest> Requests { get; } = new();

        public IReadOnlyCollection<string> RegisteredKinds => throw new NotSupportedException();

        public async Task<TrashAction> DeleteAsync(IReadOnlyCollection<TrashDeleteRequest> items, CancellationToken cancellationToken = default)
        {
            foreach (var item in items)
            {
                Requests.Add(item);
                if (item.Kind == "note")
                    await _notes.DeleteNoteAsync(item.ItemId);
                else
                    await _folders.DeleteFolderAsync(item.ItemId);
            }
            return new TrashAction("batch", Array.Empty<TrashEntry>(), 0);
        }

        public Task<TrashPage> ListAsync(TrashListQuery query, CancellationToken cancellationToken = default) =>
            Task.FromResult(new TrashPage(Array.Empty<TrashListing>(), null));

        public Task<int> CountAsync(CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<IReadOnlyDictionary<string, int>> CountByKindAsync(CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<IReadOnlyList<TrashRestoreResult>> RestoreAsync(IReadOnlyCollection<string> entryIds, TrashRestoreTarget? target = null, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<IReadOnlyList<TrashRestoreResult>> RestoreBatchAsync(string batchId, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<TrashPurgeResult> PurgeAsync(string entryId, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<TrashEmptyResult> EmptyAsync(CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<int> SweepExpiredAsync(CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task ReconcileAsync(CancellationToken cancellationToken = default) => throw new NotSupportedException();
    }

    /// <summary>Runs an edit once when the adapter looks up a folder between its check and its write.</summary>
    private sealed class EditOnLookup(INoteFolderService inner, string folderId, Func<Task> edit) : INoteFolderService
    {
        private bool _done;

        public Task<IEnumerable<NoteFolder>> GetAllFoldersAsync() => inner.GetAllFoldersAsync();

        public async Task<NoteFolder?> GetFolderAsync(string id)
        {
            if (id == folderId && !_done)
            {
                _done = true;
                await edit();
            }
            return await inner.GetFolderAsync(id);
        }

        public Task<Result> SaveFolderAsync(NoteFolder folder) => inner.SaveFolderAsync(folder);

        public Task<Result> SaveFolderIfUnchangedAsync(NoteFolder folder, NoteFolder? expected) => inner.SaveFolderIfUnchangedAsync(folder, expected);

        public Task<Result> DeleteFolderAsync(string id) => inner.DeleteFolderAsync(id);
    }

    private static Block Para(string id, string text) => new() { Id = id, Type = BlockType.Text, Spans = { Mnemo.Core.Models.InlineSpan.Plain(text) } };

    private static Note NoteOf(string title, params Block[] blocks) => new()
    {
        NoteId = "n1",
        Title = title,
        CreatedAt = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc),
        Blocks = [.. blocks],
    };

    private static string Body(Note note) => NoteSyncAdapter.Project(note);

    private static (NoteSyncAdapter Notes, NoteFolderSyncAdapter Folders, DeletingTrash Trash) Adapters(NoteSidMigrationHarness h)
    {
        var trash = new DeletingTrash(h.Notes, h.Folders);
        return (new NoteSyncAdapter(h.Notes, h.Folders, trash, h.Storage, h.Store, h.Store), new NoteFolderSyncAdapter(h.Folders, trash), trash);
    }

    private static string Merge(string? baseBody, string local, string localHlc, string remote, string remoteHlc) =>
        new NoteSyncAdapter(null!, null!, null!, null!, null!, null!).Merge(new SyncMergeInput("n1", baseBody, local, localHlc, remote, remoteHlc));

    [Fact]
    public async Task A_scan_leaves_out_the_sid_version_and_modified_time()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        await h.Notes.SaveNoteAsync(NoteOf("Cells", Para("b1", "mitosis")));

        var body = Assert.Single(await Adapters(h).Notes.ScanAsync(default)).Body;

        var node = (JsonObject)JsonNode.Parse(body)!;
        foreach (var key in new[] { "sid", "ver", "modifiedAt" })
            Assert.False(node.ContainsKey(key), key);
        Assert.Equal("Cells", (string?)node["title"]);
    }

    [Fact]
    public async Task Applying_a_new_note_mints_its_sid_here_and_reads_back_the_same_body()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var body = Body(NoteOf("Cells", Para("b1", "mitosis")));

        var result = await Adapters(h).Notes.ApplyAsync("n1", body, null, default);

        Assert.Equal(SyncApplyStatus.Applied, result.Status);
        Assert.Equal(body, result.StoredBody);
        var stored = (await h.Notes.GetNoteAsync("n1"))!;
        Assert.True(Mnemo.Core.Identity.Sid.IsWellFormedNoteSid(stored.Sid));
        Assert.Equal(1, stored.Ver);
    }

    [Fact]
    public async Task Applying_over_an_existing_note_keeps_its_sid_and_advances_the_version()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        await h.Notes.SaveNoteAsync(NoteOf("Cells", Para("b1", "mitosis")));
        var before = (await h.Notes.GetNoteAsync("n1"))!;
        var adapter = Adapters(h).Notes;
        var current = (await adapter.ScanAsync(default)).Single().Body;

        await adapter.ApplyAsync("n1", Body(NoteOf("Cells II", Para("b1", "meiosis"))), current, default);

        var after = (await h.Notes.GetNoteAsync("n1"))!;
        Assert.Equal(before.Sid, after.Sid);
        Assert.Equal(before.Ver + 1, after.Ver);
        Assert.Equal("Cells II", after.Title);
    }

    [Theory]
    [InlineData("rename", false)]
    [InlineData("rename", true)]
    [InlineData("tag everywhere", false)]
    [InlineData("body", true)]
    public async Task An_edit_between_the_check_and_the_write_of_a_note_is_kept(string kind, bool blockRows)
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows);
        await h.Folders.SaveFolderAsync(new NoteFolder { FolderId = "f1", Name = "Biology" });
        var note = NoteOf("Cells", Para("b1", "mitosis"));
        note.Tags = ["cell"];
        await h.Notes.SaveNoteAsync(note);
        var current = Body((await h.Notes.GetNoteAsync("n1"))!);
        var folders = new EditOnLookup(h.Folders, "f1", async () =>
        {
            if (kind == "rename")
                await h.Store.RenameAsync("n1", "Renamed here");
            else if (kind == "body")
                await h.Store.CommitAsync("n1", [Para("b1", "typed here")], (await h.Notes.GetNoteAsync("n1"))!.Ver, "req-1");
            else
                await h.Store.RenameTagEverywhereAsync("cell", "biology");
        });
        var adapter = new NoteSyncAdapter(h.Notes, folders, new DeletingTrash(h.Notes, h.Folders), h.Storage, h.Store, h.Store);
        var remote = NoteOf("Theirs", Para("b1", "meiosis"));
        remote.FolderId = "f1";

        var result = await adapter.ApplyAsync("n1", Body(remote), current, default);

        Assert.Equal(SyncApplyStatus.Stale, result.Status);
        var after = Body((await h.Notes.GetNoteAsync("n1"))!);
        Assert.NotEqual(current, after);
        Assert.Equal(SyncApplyStatus.Applied, (await adapter.ApplyAsync("n1", Body(remote), after, default)).Status);
        Assert.Equal("Theirs", (await h.Notes.GetNoteAsync("n1"))!.Title);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task An_edit_between_the_check_and_the_write_of_a_folder_is_kept(bool exists)
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        await h.Folders.SaveFolderAsync(new NoteFolder { FolderId = "parent", Name = "Science" });
        if (exists)
            await h.Folders.SaveFolderAsync(new NoteFolder { FolderId = "f1", Name = "Biology" });
        var trash = new DeletingTrash(h.Notes, h.Folders);
        var current = (await new NoteFolderSyncAdapter(h.Folders, trash).ScanAsync(default)).SingleOrDefault(e => e.Id == "f1")?.Body;
        var folders = new EditOnLookup(h.Folders, "parent", () => h.Folders.SaveFolderAsync(new NoteFolder { FolderId = "f1", Name = "Named here" }));

        var result = await new NoteFolderSyncAdapter(folders, trash)
            .ApplyAsync("f1", """{"folderId":"f1","name":"Theirs","order":0,"parentId":"parent"}""", current, default);

        Assert.Equal(SyncApplyStatus.Stale, result.Status);
        Assert.Equal("Named here", (await h.Folders.GetFolderAsync("f1"))!.Name);
    }

    [Fact]
    public async Task A_note_edited_since_the_scan_is_not_overwritten()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        await h.Notes.SaveNoteAsync(NoteOf("Mine", Para("b1", "x")));

        var result = await Adapters(h).Notes.ApplyAsync("n1", Body(NoteOf("Theirs", Para("b1", "x"))), "stale body", default);

        Assert.Equal(SyncApplyStatus.Stale, result.Status);
        Assert.Equal("Mine", (await h.Notes.GetNoteAsync("n1"))!.Title);
    }

    [Fact]
    public async Task A_remote_delete_goes_through_the_trash()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        await h.Notes.SaveNoteAsync(NoteOf("Cells", Para("b1", "x")));
        var (adapter, _, trash) = Adapters(h);
        var current = (await adapter.ScanAsync(default)).Single().Body;

        var result = await adapter.ApplyAsync("n1", null, current, default);

        Assert.Equal(SyncApplyStatus.Applied, result.Status);
        Assert.Equal(new TrashDeleteRequest("note", "n1", Alone: true), Assert.Single(trash.Requests));
        Assert.Null(await h.Notes.GetNoteAsync("n1"));
    }

    [Fact]
    public async Task An_edit_that_wins_over_a_delete_brings_the_note_back_out_of_the_trash()
    {
        await using var h = await Mnemo.Infrastructure.Tests.ImportExport.NotesMarkdownImportHarness.CreateAsync();
        var note = await h.SeedAsync(NoteOf("Cells", Para("b1", "x")));
        await h.Trash.DeleteAsync([new TrashDeleteRequest("note", note.NoteId)]);
        Assert.Null(await h.Notes.GetNoteAsync(note.NoteId));
        var adapter = new NoteSyncAdapter(h.Notes, h.Folders, h.Trash, h.Storage, h.Store, h.Store);

        var edited = NoteOf("Cells", Para("b1", "x"), Para("b2", "added elsewhere"));
        var result = await adapter.ApplyAsync(note.NoteId, Body(edited), null, default);

        Assert.Equal(SyncApplyStatus.Applied, result.Status);
        var stored = await h.Notes.GetNoteAsync(note.NoteId);
        Assert.Equal(2, stored!.Blocks.Count);
        Assert.Equal(0, await h.Trash.CountAsync());
        Assert.Equal(result.StoredBody, Assert.Single(await adapter.ScanAsync(default)).Body);
    }

    [Fact]
    public async Task A_remote_delete_of_a_page_leaves_the_sub_pages_the_other_device_kept()
    {
        await using var h = await Mnemo.Infrastructure.Tests.ImportExport.NotesMarkdownImportHarness.CreateAsync();
        var page = await h.SeedAsync(NoteOf("Cells", Para("b1", "x")));
        var child = await h.SeedAsync(new Note { NoteId = "n2", Title = "Mitosis", ParentNoteId = page.NoteId });
        var adapter = new NoteSyncAdapter(h.Notes, h.Folders, h.Trash, h.Storage, h.Store, h.Store);
        var local = (await adapter.ScanAsync(default)).Single(entity => entity.Id == page.NoteId).Body;

        await adapter.ApplyAsync(page.NoteId, null, local, default);

        Assert.Equal(child.NoteId, Assert.Single(await adapter.ScanAsync(default)).Id);
    }

    [Fact]
    public async Task An_edit_to_a_sub_page_that_was_deleted_with_its_parent_brings_back_only_that_page()
    {
        await using var h = await Mnemo.Infrastructure.Tests.ImportExport.NotesMarkdownImportHarness.CreateAsync();
        var page = await h.SeedAsync(NoteOf("Cells", Para("b1", "x")));
        var child = await h.SeedAsync(new Note { NoteId = "n2", Title = "Mitosis", ParentNoteId = page.NoteId, Blocks = [Para("b2", "y")] });
        await h.Trash.DeleteAsync([new TrashDeleteRequest("note", page.NoteId)]);
        var adapter = new NoteSyncAdapter(h.Notes, h.Folders, h.Trash, h.Storage, h.Store, h.Store);

        var edited = Body(new Note { NoteId = "n2", Title = "Mitosis", ParentNoteId = page.NoteId, CreatedAt = child.CreatedAt, Blocks = [Para("b2", "edited elsewhere")] });
        var result = await adapter.ApplyAsync(child.NoteId, edited, null, default);

        Assert.Equal(SyncApplyStatus.Applied, result.Status);
        Assert.NotNull(await h.Notes.GetNoteAsync(child.NoteId));
        Assert.Null(await h.Notes.GetNoteAsync(page.NoteId));
        Assert.Equal(1, await h.Trash.CountAsync());
    }

    [Fact]
    public async Task A_note_filed_in_a_folder_that_has_not_arrived_waits()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var note = NoteOf("Cells", Para("b1", "x"));
        note.FolderId = "f1";

        var result = await Adapters(h).Notes.ApplyAsync("n1", Body(note), null, default);

        Assert.Equal(SyncApplyStatus.MissingDependency, result.Status);
        Assert.Null(await h.Notes.GetNoteAsync("n1"));
    }

    [Fact]
    public async Task A_folder_round_trips_and_a_child_waits_for_its_parent()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var folders = Adapters(h).Folders;
        var parent = new NoteFolder { FolderId = "p", Name = "Biology" };
        var child = new NoteFolder { FolderId = "c", Name = "Cells", ParentId = "p" };
        var parentBody = (await Project(folders, parent));
        var childBody = (await Project(folders, child));

        Assert.Equal(SyncApplyStatus.MissingDependency, (await folders.ApplyAsync("c", childBody, null, default)).Status);
        var applied = await folders.ApplyAsync("p", parentBody, null, default);
        Assert.Equal(parentBody, applied.StoredBody);
        Assert.Equal(SyncApplyStatus.Applied, (await folders.ApplyAsync("c", childBody, null, default)).Status);
    }

    [Fact]
    public async Task A_move_that_would_put_a_folder_inside_itself_keeps_it_in_place_and_says_so()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var folders = Adapters(h).Folders;
        await h.Folders.SaveFolderAsync(new NoteFolder { FolderId = "x", Name = "X" });
        await h.Folders.SaveFolderAsync(new NoteFolder { FolderId = "y", Name = "Y", ParentId = "x" });
        var current = (await folders.ScanAsync(default)).Single(e => e.Id == "x").Body;
        var moved = await Project(folders, new NoteFolder { FolderId = "x", Name = "X renamed", ParentId = "y" });

        var result = await folders.ApplyAsync("x", moved, current, default);

        Assert.Equal(SyncApplyStatus.Applied, result.Status);
        Assert.True(result.Corrected);
        var stored = await h.Folders.GetFolderAsync("x");
        Assert.Null(stored!.ParentId);
        Assert.Equal("X renamed", stored.Name);
        Assert.Equal("x", (await h.Folders.GetFolderAsync("y"))!.ParentId);
    }

    private static async Task<string> Project(NoteFolderSyncAdapter adapter, NoteFolder folder)
    {
        // Applying into a scratch store is the only public way to get the projection.
        await using var scratch = await NoteSidMigrationHarness.CreateAsync();
        var probe = new NoteFolderSyncAdapter(scratch.Folders, new DeletingTrash(scratch.Notes, scratch.Folders));
        await scratch.Folders.SaveFolderAsync(folder);
        return (await probe.ScanAsync(default)).Single().Body;
    }

    [Fact]
    public void Edits_to_different_blocks_on_each_side_both_survive_in_either_order()
    {
        var baseBody = Body(NoteOf("T", Para("b1", "one"), Para("b2", "two")));
        var local = Body(NoteOf("T", Para("b1", "ONE"), Para("b2", "two")));
        var remote = Body(NoteOf("T", Para("b1", "one"), Para("b2", "TWO")));

        var one = Merge(baseBody, local, Old, remote, New);
        var two = Merge(baseBody, remote, New, local, Old);

        Assert.Equal(one, two);
        var merged = NoteSyncAdapter.Read(one);
        Assert.Equal("ONE", merged.Blocks!.Single(b => b.Id == "b1").Content);
        Assert.Equal("TWO", merged.Blocks!.Single(b => b.Id == "b2").Content);
    }

    [Fact]
    public void A_title_changed_on_one_side_is_kept()
    {
        var baseBody = Body(NoteOf("Old", Para("b1", "x")));
        var local = Body(NoteOf("Renamed", Para("b1", "x")));
        var remote = Body(NoteOf("Old", Para("b1", "x"), Para("b2", "added")));

        var merged = NoteSyncAdapter.Read(Merge(baseBody, local, Old, remote, New));

        Assert.Equal("Renamed", merged.Title);
        Assert.Equal(2, merged.Blocks!.Count);
    }

    [Fact]
    public void An_insert_on_one_side_does_not_clash_with_an_edit_below_it()
    {
        var baseBody = Body(NoteOf("T", Para("b1", "one"), Para("b2", "two")));
        var local = Body(NoteOf("T", Para("b0", "new"), Para("b1", "one"), Para("b2", "two")));
        var remote = Body(NoteOf("T", Para("b1", "one"), Para("b2", "TWO")));

        var merged = NoteSyncAdapter.Read(Merge(baseBody, local, Old, remote, New));

        Assert.Equal(3, merged.Blocks!.Count);
        Assert.Equal(new[] { 0, 1, 2 }, merged.Blocks.Select(b => b.Order));
        Assert.Equal("TWO", merged.Blocks.Single(b => b.Id == "b2").Content);
    }

    [Fact]
    public void Typing_in_one_paragraph_on_both_devices_merges_into_that_paragraph()
    {
        var baseBody = Body(NoteOf("T", Para("b1", "This is a test.")));
        var local = Body(NoteOf("T", Para("b1", "This is a short test.")));
        var remote = Body(NoteOf("T", Para("b1", "This is a test. More text.")));

        var merged = NoteSyncAdapter.Read(Merge(baseBody, local, Old, remote, New));

        Assert.Equal("This is a short test. More text.", merged.Blocks!.Single().Content);
    }

    [Fact]
    public void A_copy_kept_for_a_clash_is_marked_in_the_block_meta()
    {
        var baseBody = Body(NoteOf("T", Para("b1", "Meet at noon.")));
        var local = Body(NoteOf("T", Para("b1", "Meet at three.")));
        var remote = Body(NoteOf("T", Para("b1", "Meet at five.")));

        var merged = NoteSyncAdapter.Read(Merge(baseBody, local, Old, remote, New));

        Assert.Equal(2, merged.Blocks!.Count);
        Assert.Equal("Meet at five.", merged.Blocks[0].Content);
        Assert.False(merged.Blocks[0].Meta.ContainsKey(NoteSyncAdapter.ConflictMetaKey));
        Assert.Equal("Meet at three.", merged.Blocks[1].Content);
        Assert.True(merged.Blocks[1].Meta.ContainsKey(NoteSyncAdapter.ConflictMetaKey));
    }
}
