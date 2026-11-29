using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Mnemo.Core.Models.Mindmap;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Mindmap;

public sealed class MindmapRestoreTests
{
    private static async Task<MindmapDocument> DocAsync(MindmapTestHarness h, string id) =>
        (await h.Service.GetAsync(id)).Value!;

    [Fact]
    public async Task Undo_OfAdd_RemovesTheAddedNodeAndEdge()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M", new List<MindmapNodeSpec> { new() { Ref = "root", Text = "Root" } })).Value!;
        var rootId = map.Elements.Single().Id;

        var before = await DocAsync(h, map.Id);
        var add = (await h.Service.ApplyAsync(map.Id, before.Revision, new MindmapEditOp[]
        {
            new AddNodesOp { Under = rootId, Nodes = new List<MindmapNodeSpec> { new() { Ref = "c", Text = "Child" } } },
        })).Value!;
        Assert.True(add.Success);
        var after = await DocAsync(h, map.Id);
        Assert.Equal(2, after.Elements.Count);

        var undo = MindmapRestoreDelta.Between(after, before);
        var restore = await h.Service.RestoreAsync(map.Id, after.Revision, undo);
        Assert.True(restore.IsSuccess);

        var reverted = await DocAsync(h, map.Id);
        Assert.Single(reverted.Elements);
        Assert.Equal(rootId, reverted.Elements.Single().Id);
        Assert.Empty(reverted.Edges);
    }

    [Fact]
    public async Task Reparenting_ARoot_DropsItsClusterSettings_AndUndoPutsThemBack()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M", new List<MindmapNodeSpec> { new() { Ref = "root", Text = "Root" } })).Value!;
        var rootId = map.Elements.Single().Id;

        var added = (await h.Service.ApplyAsync(map.Id, map.Revision, new MindmapEditOp[]
        {
            new AddNodesOp { Nodes = new List<MindmapNodeSpec> { new() { Ref = "other", Text = "Other" } } },
        })).Value!;
        var otherId = added.CreatedIds["other"];
        var chosen = (await h.Service.ApplyAsync(map.Id, added.Revision, new MindmapEditOp[]
        {
            new LayoutOp { Root = otherId, Algorithm = MindmapLayoutAlgorithms.Radial },
        })).Value!;
        Assert.True(chosen.Success);
        Assert.Contains((await DocAsync(h, map.Id)).Clusters, c => c.RootId == otherId);

        var moved = (await h.Service.ApplyAsync(map.Id, chosen.Revision, new MindmapEditOp[]
        {
            new MoveOp { Id = otherId, Under = rootId },
        })).Value!;
        Assert.True(moved.Success);
        Assert.DoesNotContain((await DocAsync(h, map.Id)).Clusters, c => c.RootId == otherId);
        Assert.Equal(new[] { otherId }, moved.Redo!.RemoveClusterRootIds);

        Assert.True((await h.Service.RestoreAsync(map.Id, moved.Revision, moved.Undo!)).IsSuccess);
        var undone = await DocAsync(h, map.Id);
        var cluster = Assert.Single(undone.Clusters, c => c.RootId == otherId);
        Assert.Equal(MindmapLayoutAlgorithms.Radial, cluster.LayoutAlgorithm);

        Assert.True((await h.Service.RestoreAsync(map.Id, undone.Revision, moved.Redo)).IsSuccess);
        Assert.DoesNotContain((await DocAsync(h, map.Id)).Clusters, c => c.RootId == otherId);
    }

    [Fact]
    public async Task Undo_OfDelete_RestoresSubtreeVerbatim()
    {
        await using var h = new MindmapTestHarness();
        var outline = new List<MindmapNodeSpec>
        {
            new()
            {
                Ref = "root", Text = "Root",
                Children = new List<MindmapNodeSpec>
                {
                    new() { Ref = "a", Text = "Alpha", Children = new List<MindmapNodeSpec> { new() { Ref = "a1", Text = "Alpha-1" } } },
                    new() { Ref = "b", Text = "Beta" },
                },
            },
        };
        var map = (await h.Service.CreateAsync("Tree", outline)).Value!;

        var before = await DocAsync(h, map.Id);
        var alphaId = before.Elements.Single(e => Text(e) == "Alpha").Id;

        var del = (await h.Service.ApplyAsync(map.Id, before.Revision, new MindmapEditOp[]
        {
            new DeleteOp { Ids = new[] { alphaId } },
        })).Value!;
        Assert.True(del.Success);
        var after = await DocAsync(h, map.Id);
        Assert.Equal(2, after.Elements.Count);

        var undo = MindmapRestoreDelta.Between(after, before);
        Assert.True((await h.Service.RestoreAsync(map.Id, after.Revision, undo)).IsSuccess);

        var reverted = await DocAsync(h, map.Id);
        Assert.Equal(before.Elements.Select(e => e.Id), reverted.Elements.Select(e => e.Id));
        Assert.Equal(before.Edges.Select(e => e.Id), reverted.Edges.Select(e => e.Id));
        Assert.Equal("Alpha-1", Text(reverted.Elements.Single(e => e.Id != alphaId && Text(e) == "Alpha-1")));
    }

    [Fact]
    public async Task Undo_OfDeletingTheFirstChild_PutsItBackAsTheFirstChild()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M", RootWithChildren("A", "B", "C"))).Value!;
        var before = await DocAsync(h, map.Id);
        var a = before.Elements.Single(e => Text(e) == "A").Id;

        var del = (await h.Service.ApplyAsync(map.Id, before.Revision, new MindmapEditOp[] { new DeleteOp { Ids = new[] { a } } })).Value!;
        Assert.True(del.Success);
        Assert.Equal(new[] { "B", "C" }, ChildTexts(await DocAsync(h, map.Id)));

        Assert.True((await h.Service.RestoreAsync(map.Id, del.Revision, del.Undo!)).Value!.Success);

        var reverted = await DocAsync(h, map.Id);
        Assert.Equal(new[] { "A", "B", "C" }, ChildTexts(reverted));
        Assert.Equal(before.Elements.Select(e => e.Id), reverted.Elements.Select(e => e.Id));
        Assert.Equal(before.Edges.Select(e => e.Id), reverted.Edges.Select(e => e.Id));
    }

    [Fact]
    public async Task UndoRedoUndo_OfDeletingTheFirstChild_KeepsTheSiblingOrder()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M", RootWithChildren("A", "B", "C"))).Value!;
        var before = await DocAsync(h, map.Id);
        var a = before.Elements.Single(e => Text(e) == "A").Id;

        var del = (await h.Service.ApplyAsync(map.Id, before.Revision, new MindmapEditOp[] { new DeleteOp { Ids = new[] { a } } })).Value!;
        var undone = (await h.Service.RestoreAsync(map.Id, del.Revision, del.Undo!)).Value!;
        Assert.True(undone.Success);
        var redone = (await h.Service.RestoreAsync(map.Id, undone.Revision, del.Redo!)).Value!;
        Assert.True(redone.Success);
        Assert.Equal(new[] { "B", "C" }, ChildTexts(await DocAsync(h, map.Id)));

        Assert.True((await h.Service.RestoreAsync(map.Id, redone.Revision, del.Undo!)).Value!.Success);

        Assert.Equal(new[] { "A", "B", "C" }, ChildTexts(await DocAsync(h, map.Id)));
    }

    [Fact]
    public async Task Undo_OfReparent_PutsTheNodeBackUnderItsOldParentAtItsOldPlace()
    {
        await using var h = new MindmapTestHarness();
        var outline = new List<MindmapNodeSpec>
        {
            new()
            {
                Ref = "root", Text = "Root",
                Children = new List<MindmapNodeSpec>
                {
                    new()
                    {
                        Ref = "a", Text = "A",
                        Children = new List<MindmapNodeSpec> { new() { Ref = "g", Text = "G" }, new() { Ref = "h", Text = "H" } },
                    },
                    new() { Ref = "d", Text = "D" },
                },
            },
        };
        var map = (await h.Service.CreateAsync("M", outline)).Value!;
        var before = await DocAsync(h, map.Id);
        var root = before.Elements.Single(e => Text(e) == "Root").Id;
        var a = before.Elements.Single(e => Text(e) == "A").Id;
        var g = before.Elements.Single(e => Text(e) == "G").Id;
        var edgesBefore = before.Edges.Select(e => (e.FromId, e.ToId)).ToList();

        var move = (await h.Service.ApplyAsync(map.Id, before.Revision, new MindmapEditOp[]
        {
            new MoveOp { Id = g, Under = root, After = a },
        })).Value!;
        Assert.True(move.Success);
        Assert.Equal(new[] { "A", "G", "D" }, ChildTexts(await DocAsync(h, map.Id)));

        Assert.True((await h.Service.RestoreAsync(map.Id, move.Revision, move.Undo!)).Value!.Success);

        var reverted = await DocAsync(h, map.Id);
        Assert.Equal(edgesBefore, reverted.Edges.Select(e => (e.FromId, e.ToId)));
        Assert.Equal(before.Edges.Select(e => e.Id), reverted.Edges.Select(e => e.Id));
    }

    [Fact]
    public async Task Undo_OfDeletingTheFirstRootCluster_PutsItBackAsTheFirstRoot()
    {
        await using var h = new MindmapTestHarness();
        var outline = new List<MindmapNodeSpec>
        {
            new() { Ref = "r1", Text = "R1", Children = new List<MindmapNodeSpec> { new() { Ref = "r1a", Text = "R1A" } } },
            new() { Ref = "r2", Text = "R2" },
        };
        var map = (await h.Service.CreateAsync("M", outline)).Value!;
        var before = await DocAsync(h, map.Id);
        var r1 = before.Elements.Single(e => Text(e) == "R1").Id;

        var del = (await h.Service.ApplyAsync(map.Id, before.Revision, new MindmapEditOp[] { new DeleteOp { Ids = new[] { r1 } } })).Value!;
        Assert.True(del.Success);
        Assert.Equal(new[] { "R2" }, (await DocAsync(h, map.Id)).Elements.Select(Text));

        Assert.True((await h.Service.RestoreAsync(map.Id, del.Revision, del.Undo!)).Value!.Success);

        var reverted = await DocAsync(h, map.Id);
        Assert.Equal(new[] { "R1", "R1A", "R2" }, reverted.Elements.Select(Text));
        Assert.Equal(before.Elements.Select(e => e.Id), reverted.Elements.Select(e => e.Id));
        Assert.Equal(before.Edges.Select(e => e.Id), reverted.Edges.Select(e => e.Id));
    }

    [Fact]
    public async Task Redo_OfDelete_ReappliesTheDeletion()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M", new List<MindmapNodeSpec>
        {
            new() { Ref = "root", Text = "Root", Children = new List<MindmapNodeSpec> { new() { Ref = "c", Text = "Child" } } },
        })).Value!;

        var before = await DocAsync(h, map.Id);
        var childId = before.Elements.Single(e => Text(e) == "Child").Id;
        Assert.True((await h.Service.ApplyAsync(map.Id, before.Revision, new MindmapEditOp[] { new DeleteOp { Ids = new[] { childId } } })).Value!.Success);
        var after = await DocAsync(h, map.Id);

        var undo = MindmapRestoreDelta.Between(after, before);
        var redo = MindmapRestoreDelta.Between(before, after);
        var reverted1 = await DocAsync(h, map.Id);
        Assert.True((await h.Service.RestoreAsync(map.Id, reverted1.Revision, undo)).IsSuccess);
        var restored = await DocAsync(h, map.Id);
        Assert.Equal(2, restored.Elements.Count);

        Assert.True((await h.Service.RestoreAsync(map.Id, restored.Revision, redo)).IsSuccess);
        var redone = await DocAsync(h, map.Id);
        Assert.Single(redone.Elements);
        Assert.DoesNotContain(redone.Elements, e => e.Id == childId);
    }

    [Fact]
    public async Task Undo_OfEdgeStyle_LeavesTheEdgesInTheirOriginalOrder()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M", new List<MindmapNodeSpec>
        {
            new()
            {
                Ref = "root", Text = "Root",
                Children = new List<MindmapNodeSpec>
                {
                    new() { Ref = "a", Text = "Alpha" },
                    new() { Ref = "b", Text = "Beta" },
                },
            },
        })).Value!;

        var before = await DocAsync(h, map.Id);
        var order = before.Edges.Select(e => e.Id).ToList();
        Assert.Equal(2, order.Count);

        Assert.True((await h.Service.ApplyAsync(map.Id, before.Revision, new MindmapEditOp[]
        {
            new SetEdgeOp { EdgeId = order[0], Style = new EdgeStyle { Color = "palette.3" } },
        })).Value!.Success);
        var after = await DocAsync(h, map.Id);
        Assert.Equal(order, after.Edges.Select(e => e.Id));

        Assert.True((await h.Service.RestoreAsync(map.Id, after.Revision, MindmapRestoreDelta.Between(after, before))).IsSuccess);

        var reverted = await DocAsync(h, map.Id);
        Assert.Equal(order, reverted.Edges.Select(e => e.Id));
        Assert.Null(reverted.Edges[0].Style);
    }

    [Fact]
    public async Task Undo_OfMove_RestoresPriorPositionAndPin()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M", new List<MindmapNodeSpec> { new() { Ref = "n", Text = "N" } })).Value!;
        var nodeId = map.Elements.Single().Id;

        var before = await DocAsync(h, map.Id);
        Assert.False(before.Elements.Single().Pinned);

        Assert.True((await h.Service.ApplyAsync(map.Id, before.Revision, new MindmapEditOp[]
        {
            new MoveOp { Id = nodeId, X = 120, Y = 240 },
        })).Value!.Success);
        var after = await DocAsync(h, map.Id);
        Assert.True(after.Elements.Single().Pinned);
        Assert.Equal(120, after.Elements.Single().X);

        var undo = MindmapRestoreDelta.Between(after, before);
        Assert.True((await h.Service.RestoreAsync(map.Id, after.Revision, undo)).IsSuccess);

        var reverted = (await DocAsync(h, map.Id)).Elements.Single();
        Assert.False(reverted.Pinned);
        Assert.Equal(0, reverted.X);
        Assert.Equal(0, reverted.Y);
    }

    [Fact]
    public async Task Restore_WithStaleRevision_IsRefusedAsAConflict()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M", new List<MindmapNodeSpec> { new() { Ref = "n", Text = "N" } })).Value!;
        var before = await DocAsync(h, map.Id);

        Assert.True((await h.Service.ApplyAsync(map.Id, before.Revision, new MindmapEditOp[] { new SetOp { Id = before.Elements.Single().Id, Text = "N2" } })).Value!.Success);

        var staleDelta = MindmapRestoreDelta.Between(await DocAsync(h, map.Id), before);
        var restore = await h.Service.RestoreAsync(map.Id, before.Revision, staleDelta);

        Assert.True(restore.IsSuccess);
        Assert.False(restore.Value!.Success);
        Assert.Equal(MindmapEditErrorCode.RevConflict, restore.Value.Error!.Code);
        Assert.Equal("N2", Text((await DocAsync(h, map.Id)).Elements.Single()));
    }

    [Fact]
    public void Between_IdenticalDocuments_IsEmpty()
    {
        var doc = new MindmapDocument
        {
            Id = "d", Title = "T", SchemaVersion = 2, Revision = 1,
            Elements = new List<MindmapElement> { new() { Id = "n1", Kind = ElementKind.Node, Content = new TextContent { Text = "x" } } },
        };

        Assert.True(MindmapRestoreDelta.Between(doc, doc).IsEmpty);
    }

    [Fact]
    public void Between_PlacesEachRestoredRowAfterTheOneBeforeItInTheTarget()
    {
        var root = Node("root");
        var a = Node("a");
        var b = Node("b");
        var rootA = Edge("ra", "root", "a");
        var rootB = Edge("rb", "root", "b");
        var from = Doc(new[] { root, b }, new[] { rootB });
        var to = Doc(new[] { root, a, b }, new[] { rootA, rootB });

        var delta = MindmapRestoreDelta.Between(from, to);

        Assert.Equal(new[] { new MindmapRestorePlacement("a", "root") }, delta.ElementPlacements);
        Assert.Equal(new[] { new MindmapRestorePlacement("ra", null) }, delta.EdgePlacements);
    }

    [Fact]
    public void Between_DoesNotPlaceARowThatIsOnlyChanged()
    {
        var from = Doc(new[] { Node("a"), Node("b") }, new[] { Edge("ab", "a", "b") });
        var to = Doc(new[] { Node("a"), Node("b") with { X = 10 } }, new[] { Edge("ab", "a", "b") with { Label = "l" } });

        var delta = MindmapRestoreDelta.Between(from, to);

        Assert.Single(delta.Elements);
        Assert.Single(delta.Edges);
        Assert.Empty(delta.ElementPlacements);
        Assert.Empty(delta.EdgePlacements);
    }

    private static List<MindmapNodeSpec> RootWithChildren(params string[] texts) => new()
    {
        new() { Text = "Root", Children = texts.Select(t => new MindmapNodeSpec { Text = t }).ToList() },
    };

    private static IEnumerable<string> ChildTexts(MindmapDocument document)
    {
        var byId = document.Elements.ToDictionary(e => e.Id);
        var root = document.Elements.Single(e => Text(e) == "Root").Id;
        return document.Edges.Where(e => e.Kind == EdgeKind.Hierarchy && e.FromId == root).Select(e => Text(byId[e.ToId])).ToList();
    }

    private static MindmapElement Node(string id) =>
        new() { Id = id, Kind = ElementKind.Node, Content = new TextContent { Text = id } };

    private static MindmapEdge Edge(string id, string from, string to) =>
        new() { Id = id, FromId = from, ToId = to, Kind = EdgeKind.Hierarchy };

    private static MindmapDocument Doc(MindmapElement[] elements, MindmapEdge[] edges) => new()
    {
        Id = "d", Title = "T", SchemaVersion = 2, Revision = 1,
        Elements = elements,
        Edges = edges,
    };

    private static string Text(MindmapElement element) => element.Content is TextContent t ? t.Text : string.Empty;
}
