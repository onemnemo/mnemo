using System.Text.Json.Nodes;
using Mnemo.Core.Models.Mindmap;
using Mnemo.Sync.Tests;
using Mnemo.Sync;
using Mnemo.Infrastructure.Services.Mindmap;
using Mnemo.Infrastructure.Services.Sync.Adapters;
using Mnemo.Infrastructure.Tests.Mindmap;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Sync;

public sealed class MindmapSyncAdapterTests
{
    private static readonly string Old = Hlc.Format(1000, 0, "a");
    private static readonly string New = Hlc.Format(2000, 0, "b");

    private static MindmapElement Text(string id, string text, double x = 0) => new()
    {
        Id = id,
        Kind = ElementKind.Text,
        Content = new FreeTextContent { Text = text },
        X = x,
    };

    private static MindmapEdge Edge(string id, string from, string to, EdgeKind kind = EdgeKind.Hierarchy) =>
        new() { Id = id, FromId = from, ToId = to, Kind = kind };

    private static MindmapDocument Doc(string id, string title, long revision, IReadOnlyList<MindmapElement> elements, IReadOnlyList<MindmapEdge>? edges = null) => new()
    {
        Id = id,
        Title = title,
        Revision = revision,
        CreatedAt = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc),
        ModifiedAt = new DateTime(2026, 1, 2, 0, 0, 0, DateTimeKind.Utc),
        Elements = elements,
        Edges = edges ?? Array.Empty<MindmapEdge>(),
    };

    private static async Task SaveAsync(MindmapTestHarness h, MindmapDocument document) =>
        await h.Store.SaveAsync(document, MindmapDocumentService.FullSearchDelta(document));

    private static string Merge(string? baseBody, string local, string localHlc, string remote, string remoteHlc) =>
        new MindmapSyncAdapter(null!, null!).Merge(new SyncMergeInput("m1", baseBody, local, localHlc, remote, remoteHlc));

    private static Mnemo.Infrastructure.Services.Trash.TrashService NewTrash(Mnemo.Infrastructure.Tests.Library.OldLayoutProfile profile) =>
        new(
            new Mnemo.Infrastructure.Services.Trash.TrashStore(profile.TrashDatabase),
            new Mnemo.Infrastructure.Services.Trash.TrashSourceRegistry([new Mnemo.Infrastructure.Services.Mindmap.Trash.MindmapTrashSource(profile.Maps)]),
            profile.Logger);

    private static string Body(MindmapDocument document) =>
        new MindmapSyncAdapter(new FixedStore(document), null!).ScanAsync(default).GetAwaiter().GetResult().Single().Body;

    private sealed class FixedStore : Mnemo.Infrastructure.Services.Mindmap.Persistence.IMindmapStore
    {
        private readonly MindmapDocument _document;

        public FixedStore(MindmapDocument document) => _document = document;

        public Task<IReadOnlyList<MindmapLibraryEntry>> GetLibraryAsync(CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<MindmapLibraryEntry>>(new[] { new MindmapLibraryEntry { Document = _document } });

        public Task InitializeAsync(CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<MindmapDocument?> LoadAsync(string id, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<IReadOnlyList<MindmapDocumentSummary>> ListAsync(CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<MindmapDocumentSummary>>([]);

        public Task<MindmapIdentity?> ResolveAsync(string sidOrId, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<bool> SaveAsync(MindmapDocument document, Mnemo.Infrastructure.Services.Mindmap.Persistence.MindmapSearchDelta searchDelta, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<bool> SaveIfUnchangedAsync(MindmapDocument document, Mnemo.Infrastructure.Services.Mindmap.Persistence.MindmapSearchDelta searchDelta, long expectedRevision, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task DeleteAsync(string id, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<IReadOnlyList<Mnemo.Infrastructure.Services.Mindmap.Persistence.MindmapSearchHit>> SearchAsync(string mapId, string query, int limit, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<IReadOnlyList<Mnemo.Infrastructure.Services.Mindmap.Persistence.MindmapSearchMatch>> SearchAllAsync(string query, int limit, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<IReadOnlyList<MindmapFolder>> GetFoldersAsync(CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task SaveFolderAsync(MindmapFolder folder, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task DeleteFolderAsync(string id, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task SetFolderAsync(string mapId, string? folderId, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task SetFavoriteAsync(string mapId, bool isFavorite, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<IReadOnlyList<StyleTemplate>> GetStyleTemplatesAsync(CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task SaveStyleTemplateAsync(StyleTemplate template, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task DeleteStyleTemplateAsync(string id, CancellationToken cancellationToken = default) => throw new NotSupportedException();
    }

    private static MindmapDocument Parse(string body) => MindmapDocumentSerializer.Deserialize(body)!;

    [Fact]
    public void Text_two_devices_changed_at_once_keeps_the_newer_and_marks_the_other()
    {
        var b = Body(Doc("m1", "Map", 1, new[] { Text("t1", "plan"), Text("t2", "keep") }));
        var local = Body(Doc("m1", "Map", 2, new[] { Text("t1", "plan the trip"), Text("t2", "keep") }));
        var remote = Body(Doc("m1", "Map", 2, new[] { Text("t1", "plan the party"), Text("t2", "keep") }));

        var one = Parse(Merge(b, local, Old, remote, New));
        var two = Parse(Merge(b, remote, New, local, Old));

        Assert.Equal(Body(one), Body(two));
        var marked = one.Elements.Single(e => e.Id == "t1");
        Assert.Equal("plan the party", ((FreeTextContent)marked.Content).Text);
        Assert.Equal("plan the trip", marked.Meta![MindmapElement.SyncConflictMetaKey]);
        Assert.Null(one.Elements.Single(e => e.Id == "t2").Meta);
    }

    [Fact]
    public void New_words_on_one_device_and_a_move_on_the_other_both_stay_without_a_mark()
    {
        var b = Body(Doc("m1", "Map", 1, new[] { Text("t1", "plan", x: 0) }));
        var local = Body(Doc("m1", "Map", 2, new[] { Text("t1", "plan the trip", x: 0) }));
        var remote = Body(Doc("m1", "Map", 2, new[] { Text("t1", "plan", x: 40) }));

        var one = Parse(Merge(b, local, Old, remote, New));
        var two = Parse(Merge(b, remote, New, local, Old));

        Assert.Equal(Body(one), Body(two));
        var element = one.Elements.Single();
        Assert.Equal("plan the trip", ((FreeTextContent)element.Content).Text);
        Assert.Equal(40, element.X);
        Assert.Null(element.Meta);
    }

    [Fact]
    public void A_mark_cleared_on_one_device_stays_cleared_when_the_other_moves_the_element()
    {
        var marked = Text("t1", "plan") with { Meta = new Dictionary<string, string> { [MindmapElement.SyncConflictMetaKey] = "other" } };
        var b = Body(Doc("m1", "Map", 1, new[] { marked }));
        var local = Body(Doc("m1", "Map", 2, new[] { Text("t1", "plan") }));
        var remote = Body(Doc("m1", "Map", 2, new[] { marked with { X = 40 } }));

        var merged = Parse(Merge(b, local, Old, remote, New)).Elements.Single();

        Assert.Null(merged.Meta);
        Assert.Equal(40, merged.X);
    }

    [Fact]
    public async Task Clearing_the_mark_drops_only_the_sync_key()
    {
        await using var h = new MindmapTestHarness();
        var marked = Text("t1", "plan") with
        {
            Meta = new Dictionary<string, string> { [MindmapElement.SyncConflictMetaKey] = "other", ["plugin.x"] = "1" },
        };
        await SaveAsync(h, Doc("m1", "Map", 1, new[] { marked }));

        var result = await h.Service.ApplyAsync("m1", 1, new MindmapEditOp[] { new SetOp { Id = "t1", ClearSyncConflict = true } });

        Assert.True(result.IsSuccess);
        var meta = (await h.Store.LoadAsync("m1"))!.Elements.Single().Meta!;
        Assert.False(meta.ContainsKey(MindmapElement.SyncConflictMetaKey));
        Assert.Equal("1", meta["plugin.x"]);
    }

    private static MindmapElement Node(string id, IElementContent content, double x = 0) => new()
    {
        Id = id,
        Kind = ElementKind.Node,
        Content = content,
        X = x,
    };

    [Fact]
    public void Code_two_devices_changed_at_once_is_marked_like_text()
    {
        var b = Body(Doc("m1", "Map", 1, new[] { Node("c1", new CodeContent { Language = "py", Source = "x = 1" }) }));
        var local = Body(Doc("m1", "Map", 2, new[] { Node("c1", new CodeContent { Language = "py", Source = "x = 2" }) }));
        var remote = Body(Doc("m1", "Map", 2, new[] { Node("c1", new CodeContent { Language = "py", Source = "x = 3" }) }));

        var merged = Parse(Merge(b, local, Old, remote, New)).Elements.Single();

        Assert.Equal("x = 3", ((CodeContent)merged.Content).Source);
        Assert.Equal("x = 2", merged.Meta![MindmapElement.SyncConflictMetaKey]);
    }

    [Fact]
    public void Words_lost_to_a_newer_tick_of_the_same_task_are_marked()
    {
        var b = Body(Doc("m1", "Map", 1, new[] { Node("k1", new TaskContent { Text = "buy" }) }));
        var local = Body(Doc("m1", "Map", 2, new[] { Node("k1", new TaskContent { Text = "buy milk" }) }));
        var remote = Body(Doc("m1", "Map", 2, new[] { Node("k1", new TaskContent { Text = "buy", Done = true }) }));

        var one = Parse(Merge(b, local, Old, remote, New));
        var two = Parse(Merge(b, remote, New, local, Old));

        Assert.Equal(Body(one), Body(two));
        var merged = one.Elements.Single();
        Assert.True(((TaskContent)merged.Content).Done);
        Assert.Equal("buy milk", merged.Meta![MindmapElement.SyncConflictMetaKey]);
    }

    [Fact]
    public void A_mark_whose_text_the_element_ends_up_holding_is_dropped()
    {
        var marked = Text("t1", "plan") with { Meta = new Dictionary<string, string> { [MindmapElement.SyncConflictMetaKey] = "trip" } };
        var b = Body(Doc("m1", "Map", 1, new[] { marked }));
        var local = Body(Doc("m1", "Map", 2, new[] { marked with { Content = new FreeTextContent { Text = "trip" } } }));
        var remote = Body(Doc("m1", "Map", 2, new[] { marked with { X = 40 } }));

        var merged = Parse(Merge(b, local, Old, remote, New)).Elements.Single();

        Assert.Equal("trip", ((FreeTextContent)merged.Content).Text);
        Assert.Equal(40, merged.X);
        Assert.Null(merged.Meta);
    }

    [Fact]
    public async Task Typing_into_a_marked_element_drops_the_mark()
    {
        await using var h = new MindmapTestHarness();
        var marked = Text("t1", "plan") with { Meta = new Dictionary<string, string> { [MindmapElement.SyncConflictMetaKey] = "trip" } };
        await SaveAsync(h, Doc("m1", "Map", 1, new[] { marked }));

        var moved = await h.Service.ApplyAsync("m1", 1, new MindmapEditOp[] { new SetOp { Id = "t1", Width = 200 } });
        Assert.True(moved.IsSuccess);
        Assert.NotNull((await h.Store.LoadAsync("m1"))!.Elements.Single().Meta);

        var typed = await h.Service.ApplyAsync("m1", 2, new MindmapEditOp[] { new SetOp { Id = "t1", Text = "plan the day" } });
        Assert.True(typed.IsSuccess);
        Assert.Null((await h.Store.LoadAsync("m1"))!.Elements.Single().Meta);
    }

    [Fact]
    public async Task A_scan_leaves_out_the_local_revision_and_modified_time()
    {
        await using var h = new MindmapTestHarness();
        await SaveAsync(h, Doc("m1", "Rocks", 7, new[] { Text("a", "igneous") }));

        var body = Assert.Single(await new MindmapSyncAdapter(h.Store, null!).ScanAsync(default)).Body;

        var node = (JsonObject)JsonNode.Parse(body)!;
        Assert.False(node.ContainsKey("revision"));
        Assert.False(node.ContainsKey("modifiedAt"));
        Assert.Equal("Rocks", (string?)node["title"]);
    }

    [Fact]
    public async Task A_map_that_cannot_be_read_fails_the_scan_instead_of_looking_deleted()
    {
        await using var h = new MindmapTestHarness();
        await SaveAsync(h, Doc("m1", "Rocks", 1, new[] { Text("a", "x") }));
        await SaveAsync(h, Doc("m2", "Sand", 1, new[] { Text("a", "x") }));
        await h.DamageAsync("UPDATE Mindmaps SET Doc = '{' WHERE Id = $id;", "m1");
        var adapter = new MindmapSyncAdapter(h.Store, null!);

        await Assert.ThrowsAsync<InvalidOperationException>(() => adapter.ScanAsync(default));
        await Assert.ThrowsAsync<InvalidOperationException>(() => adapter.ScanAsync(new HashSet<string> { "m1" }, default));
        Assert.Equal("m2", Assert.Single(await adapter.ScanAsync(new HashSet<string> { "m2" }, default)).Id);
    }

    [Fact]
    public async Task A_revision_bump_alone_does_not_change_the_body()
    {
        await using var h = new MindmapTestHarness();
        var adapter = new MindmapSyncAdapter(h.Store, null!);
        await SaveAsync(h, Doc("m1", "Rocks", 1, new[] { Text("a", "igneous") }));
        var first = (await adapter.ScanAsync(default)).Single().Body;

        await SaveAsync(h, Doc("m1", "Rocks", 9, new[] { Text("a", "igneous") }) with { ModifiedAt = DateTime.UtcNow });

        Assert.Equal(first, (await adapter.ScanAsync(default)).Single().Body);
    }

    [Fact]
    public async Task Applying_a_new_map_stores_it_and_reads_back_the_same_body()
    {
        await using var source = new MindmapTestHarness();
        await SaveAsync(source, Doc("m1", "Rocks", 3, new[] { Text("a", "igneous"), Text("b", "basalt") }, new[] { Edge("e1", "a", "b") }));
        var body = (await new MindmapSyncAdapter(source.Store, null!).ScanAsync(default)).Single().Body;
        await using var target = new MindmapTestHarness();
        var adapter = new MindmapSyncAdapter(target.Store, null!);

        var result = await adapter.ApplyAsync("m1", body, null, default);

        Assert.Equal(SyncApplyStatus.Applied, result.Status);
        Assert.Equal(body, result.StoredBody);
        Assert.Equal(1, (await target.Store.LoadAsync("m1"))!.Revision);
        Assert.Equal(body, (await adapter.ScanAsync(default)).Single().Body);
    }

    [Fact]
    public async Task An_edit_that_wins_over_a_delete_brings_the_map_back_out_of_the_trash()
    {
        await using var profile = await Mnemo.Infrastructure.Tests.Library.OldLayoutProfile.CreateAsync(oldLayout: false);
        using var trash = NewTrash(profile);
        var map = Doc("m1", "Rocks", 1, new[] { Text("a", "igneous") });
        await profile.Maps.SaveAsync(map, MindmapDocumentService.FullSearchDelta(map));
        await trash.DeleteAsync([new Mnemo.Core.Models.Trash.TrashDeleteRequest("mindmap", "m1")]);
        Assert.Null(await profile.Maps.LoadAsync("m1"));
        var adapter = new MindmapSyncAdapter(profile.Maps, trash);

        var edited = Body(Doc("m1", "Rocks", 1, new[] { Text("a", "igneous"), Text("b", "added elsewhere") }));
        var result = await adapter.ApplyAsync("m1", edited, null, default);

        Assert.Equal(SyncApplyStatus.Applied, result.Status);
        Assert.Equal(2, (await profile.Maps.LoadAsync("m1"))!.Elements.Count);
        Assert.Equal(0, await trash.CountAsync());
    }

    [Fact]
    public async Task A_conditional_save_writes_nothing_once_an_edit_moved_the_map_on()
    {
        await using var h = new MindmapTestHarness();
        await SaveAsync(h, Doc("m1", "Rocks", 3, new[] { Text("a", "igneous") }));
        var synced = Doc("m1", "Rocks", 4, new[] { Text("a", "from sync") });

        Assert.False(await h.Store.SaveIfUnchangedAsync(synced, MindmapDocumentService.FullSearchDelta(synced), 2));
        Assert.Equal("igneous", ((FreeTextContent)(await h.Store.LoadAsync("m1"))!.Elements[0].Content).Text);
        Assert.False(await h.Store.SaveIfUnchangedAsync(Doc("m1", "Rocks", 1, new[] { Text("a", "new") }), new(), 0));
        Assert.True(await h.Store.SaveIfUnchangedAsync(synced, MindmapDocumentService.FullSearchDelta(synced), 3));
    }

    [Fact]
    public async Task Applying_over_an_existing_map_raises_its_revision()
    {
        await using var h = new MindmapTestHarness();
        var adapter = new MindmapSyncAdapter(h.Store, null!);
        await SaveAsync(h, Doc("m1", "Rocks", 5, new[] { Text("a", "igneous") }));
        var current = (await adapter.ScanAsync(default)).Single().Body;
        var incoming = Body(Doc("m1", "Rocks and minerals", 1, new[] { Text("a", "igneous") }));

        await adapter.ApplyAsync("m1", incoming, current, default);

        var stored = (await h.Store.LoadAsync("m1"))!;
        Assert.Equal(6, stored.Revision);
        Assert.Equal("Rocks and minerals", stored.Title);
    }

    [Fact]
    public async Task A_map_edited_since_the_scan_is_not_overwritten()
    {
        await using var h = new MindmapTestHarness();
        var adapter = new MindmapSyncAdapter(h.Store, null!);
        await SaveAsync(h, Doc("m1", "Mine", 1, new[] { Text("a", "x") }));

        var result = await adapter.ApplyAsync("m1", Body(Doc("m1", "Theirs", 1, new[] { Text("a", "x") })), "not the current body", default);

        Assert.Equal(SyncApplyStatus.Stale, result.Status);
        Assert.Equal("Mine", (await h.Store.LoadAsync("m1"))!.Title);
    }

    [Fact]
    public async Task Applying_a_delete_moves_the_map_to_the_trash()
    {
        await using var profile = await Mnemo.Infrastructure.Tests.Library.OldLayoutProfile.CreateAsync(oldLayout: false);
        using var trash = NewTrash(profile);
        var adapter = new MindmapSyncAdapter(profile.Maps, trash);
        var map = Doc("m1", "Rocks", 1, new[] { Text("a", "x") });
        await profile.Maps.SaveAsync(map, MindmapDocumentService.FullSearchDelta(map));
        var current = (await adapter.ScanAsync(default)).Single().Body;

        var result = await adapter.ApplyAsync("m1", null, current, default);

        Assert.Equal(SyncApplyStatus.Applied, result.Status);
        Assert.Null(result.StoredBody);
        Assert.Null(await profile.Maps.LoadAsync("m1"));
        Assert.Equal(1, await trash.CountAsync());
    }

    [Fact]
    public void Elements_added_on_both_sides_all_survive_and_the_order_of_sides_does_not_matter()
    {
        var baseBody = Body(Doc("m1", "T", 1, new[] { Text("a", "root") }));
        var local = Body(Doc("m1", "T", 2, new[] { Text("a", "root"), Text("l", "mine") }));
        var remote = Body(Doc("m1", "T", 2, new[] { Text("a", "root"), Text("r", "theirs") }));

        var one = Merge(baseBody, local, Old, remote, New);
        var two = Merge(baseBody, remote, New, local, Old);

        Assert.Equal(one, two);
        Assert.Equal(new[] { "a", "l", "r" }, Parse(one).Elements.Select(e => e.Id).OrderBy(x => x, StringComparer.Ordinal));
    }

    [Fact]
    public void Moving_different_elements_on_each_side_keeps_both_moves()
    {
        var baseBody = Body(Doc("m1", "T", 1, new[] { Text("a", "A"), Text("b", "B") }));
        var local = Body(Doc("m1", "T", 2, new[] { Text("a", "A", x: 50), Text("b", "B") }));
        var remote = Body(Doc("m1", "T", 2, new[] { Text("a", "A"), Text("b", "B", x: 90) }));

        var merged = Parse(Merge(baseBody, local, Old, remote, New));

        Assert.Equal(50, merged.Elements.Single(e => e.Id == "a").X);
        Assert.Equal(90, merged.Elements.Single(e => e.Id == "b").X);
    }

    [Fact]
    public void An_edge_to_an_element_the_other_side_deleted_is_dropped()
    {
        var baseBody = Body(Doc("m1", "T", 1, new[] { Text("a", "A"), Text("b", "B") }));
        var local = Body(Doc("m1", "T", 2, new[] { Text("a", "A") }));
        var remote = Body(Doc("m1", "T", 2, new[] { Text("a", "A"), Text("b", "B") }, new[] { Edge("e1", "a", "b") }));

        var merged = Merge(baseBody, local, Old, remote, New);

        Assert.Empty(Parse(merged).Edges);
        Assert.Null(MindmapDocumentService.Validate(Parse(merged)));
        Assert.Equal(merged, Merge(baseBody, remote, New, local, Old));
    }

    [Fact]
    public void Two_parents_chosen_for_one_node_leave_one_hierarchy_edge_and_a_link()
    {
        var elements = new[] { Text("a", "A"), Text("b", "B"), Text("c", "C") };
        var baseBody = Body(Doc("m1", "T", 1, elements));
        var local = Body(Doc("m1", "T", 2, elements, new[] { Edge("e1", "a", "c") }));
        var remote = Body(Doc("m1", "T", 2, elements, new[] { Edge("e2", "b", "c") }));

        var merged = Merge(baseBody, local, Old, remote, New);

        var edges = Parse(merged).Edges;
        Assert.Equal(2, edges.Count);
        Assert.Equal("e1", Assert.Single(edges, e => e.Kind == EdgeKind.Hierarchy).Id);
        Assert.Equal(merged, Merge(baseBody, remote, New, local, Old));
    }

    [Fact]
    public void A_hierarchy_cycle_made_by_two_reparentings_is_broken()
    {
        var elements = new[] { Text("a", "A"), Text("b", "B") };
        var baseBody = Body(Doc("m1", "T", 1, elements));
        var local = Body(Doc("m1", "T", 2, elements, new[] { Edge("e1", "a", "b") }));
        var remote = Body(Doc("m1", "T", 2, elements, new[] { Edge("e2", "b", "a") }));

        var merged = Merge(baseBody, local, Old, remote, New);

        var document = Parse(merged);
        Assert.Null(MindmapDocumentService.Validate(document));
        Assert.Equal(1, document.Edges.Count(e => e.Kind == EdgeKind.Hierarchy));
        Assert.Equal(merged, Merge(baseBody, remote, New, local, Old));
    }

    [Fact]
    public void A_frame_loses_children_that_no_longer_exist()
    {
        var frame = new MindmapElement
        {
            Id = "f",
            Kind = ElementKind.Frame,
            Content = new FrameContent { Title = "F", ChildIds = new[] { "a", "b" } },
        };
        var baseBody = Body(Doc("m1", "T", 1, new[] { frame, Text("a", "A"), Text("b", "B") }));
        var local = Body(Doc("m1", "T", 2, new[] { frame, Text("a", "A") }));
        var remote = Body(Doc("m1", "T", 2, new[] { frame, Text("a", "A"), Text("b", "B") }));

        var merged = Parse(Merge(baseBody, local, Old, remote, New));

        var kept = Assert.IsType<FrameContent>(merged.Elements.Single(e => e.Id == "f").Content);
        Assert.Equal(new[] { "a" }, kept.ChildIds);
    }
}
