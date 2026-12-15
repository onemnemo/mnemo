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
        new MindmapSyncAdapter(null!).Merge(new SyncMergeInput("m1", baseBody, local, localHlc, remote, remoteHlc));

    private static string Body(MindmapDocument document) =>
        new MindmapSyncAdapter(new FixedStore(document)).ScanAsync(default).GetAwaiter().GetResult().Single().Body;

    private sealed class FixedStore : Mnemo.Infrastructure.Services.Mindmap.Persistence.IMindmapStore
    {
        private readonly MindmapDocument _document;

        public FixedStore(MindmapDocument document) => _document = document;

        public Task<IReadOnlyList<MindmapLibraryEntry>> GetLibraryAsync(CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<MindmapLibraryEntry>>(new[] { new MindmapLibraryEntry { Document = _document } });

        public Task InitializeAsync(CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<MindmapDocument?> LoadAsync(string id, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<IReadOnlyList<MindmapDocumentSummary>> ListAsync(CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<MindmapIdentity?> ResolveAsync(string sidOrId, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<bool> SaveAsync(MindmapDocument document, Mnemo.Infrastructure.Services.Mindmap.Persistence.MindmapSearchDelta searchDelta, CancellationToken cancellationToken = default) => throw new NotSupportedException();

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
    public async Task A_scan_leaves_out_the_local_revision_and_modified_time()
    {
        await using var h = new MindmapTestHarness();
        await SaveAsync(h, Doc("m1", "Rocks", 7, new[] { Text("a", "igneous") }));

        var body = Assert.Single(await new MindmapSyncAdapter(h.Store).ScanAsync(default)).Body;

        var node = (JsonObject)JsonNode.Parse(body)!;
        Assert.False(node.ContainsKey("revision"));
        Assert.False(node.ContainsKey("modifiedAt"));
        Assert.Equal("Rocks", (string?)node["title"]);
    }

    [Fact]
    public async Task A_revision_bump_alone_does_not_change_the_body()
    {
        await using var h = new MindmapTestHarness();
        var adapter = new MindmapSyncAdapter(h.Store);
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
        var body = (await new MindmapSyncAdapter(source.Store).ScanAsync(default)).Single().Body;
        await using var target = new MindmapTestHarness();
        var adapter = new MindmapSyncAdapter(target.Store);

        var result = await adapter.ApplyAsync("m1", body, null, default);

        Assert.Equal(SyncApplyStatus.Applied, result.Status);
        Assert.Equal(body, result.StoredBody);
        Assert.Equal(1, (await target.Store.LoadAsync("m1"))!.Revision);
        Assert.Equal(body, (await adapter.ScanAsync(default)).Single().Body);
    }

    [Fact]
    public async Task Applying_over_an_existing_map_raises_its_revision()
    {
        await using var h = new MindmapTestHarness();
        var adapter = new MindmapSyncAdapter(h.Store);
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
        var adapter = new MindmapSyncAdapter(h.Store);
        await SaveAsync(h, Doc("m1", "Mine", 1, new[] { Text("a", "x") }));

        var result = await adapter.ApplyAsync("m1", Body(Doc("m1", "Theirs", 1, new[] { Text("a", "x") })), "not the current body", default);

        Assert.Equal(SyncApplyStatus.Stale, result.Status);
        Assert.Equal("Mine", (await h.Store.LoadAsync("m1"))!.Title);
    }

    [Fact]
    public async Task Applying_a_delete_removes_the_map()
    {
        await using var h = new MindmapTestHarness();
        var adapter = new MindmapSyncAdapter(h.Store);
        await SaveAsync(h, Doc("m1", "Rocks", 1, new[] { Text("a", "x") }));
        var current = (await adapter.ScanAsync(default)).Single().Body;

        var result = await adapter.ApplyAsync("m1", null, current, default);

        Assert.Equal(SyncApplyStatus.Applied, result.Status);
        Assert.Null(result.StoredBody);
        Assert.Null(await h.Store.LoadAsync("m1"));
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
