using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using Mnemo.Core.Models.Mindmap;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Mindmap;

public sealed class MindmapWriteContractTests
{
    private static async Task<MindmapDocument> DocAsync(MindmapTestHarness h, string id) =>
        (await h.Service.GetAsync(id)).Value!;

    private static string Text(MindmapElement element) => element.Content is TextContent t ? t.Text : string.Empty;

    [Fact]
    public async Task Apply_AnswersWithTheDeltaPairAndTheRevisionItAppliedAgainst()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M", new[] { new MindmapNodeSpec { Ref = "root", Text = "Root" } })).Value!;
        var before = await DocAsync(h, map.Id);

        var edit = (await h.Service.ApplyAsync(map.Id, before.Revision, new MindmapEditOp[]
        {
            new AddNodesOp { Under = before.Elements.Single().Id, Nodes = new[] { new MindmapNodeSpec { Ref = "c", Text = "Child" } } },
        })).Value!;

        Assert.True(edit.Success);
        Assert.Equal(before.Revision, edit.BaseRevision);
        Assert.Equal(before.Revision + 1, edit.Revision);
        Assert.NotNull(edit.Undo);
        Assert.NotNull(edit.Redo);
        Assert.NotNull(edit.Order);
        Assert.Equal((await DocAsync(h, map.Id)).Elements.Select(e => e.Id), edit.Order!.Elements);
    }

    [Fact]
    public async Task Apply_ResultUndo_RestoresThePreImage()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M", new[] { new MindmapNodeSpec { Ref = "root", Text = "Root" } })).Value!;
        var before = await DocAsync(h, map.Id);
        var rootId = before.Elements.Single().Id;

        var edit = (await h.Service.ApplyAsync(map.Id, before.Revision, new MindmapEditOp[]
        {
            new AddNodesOp { Under = rootId, Nodes = new[] { new MindmapNodeSpec { Ref = "c", Text = "Child" } } },
        })).Value!;

        var undone = (await h.Service.RestoreAsync(map.Id, edit.Revision, edit.Undo!)).Value!;

        Assert.True(undone.Success);
        var reverted = await DocAsync(h, map.Id);
        Assert.Equal(rootId, reverted.Elements.Single().Id);
        Assert.Empty(reverted.Edges);
    }

    [Fact]
    public async Task Apply_RebasedBatch_ReportsTheRevisionItRebasedOntoNotTheOneAskedFor()
    {
        await using var h = new MindmapTestHarness();
        var (mapId, a, b) = await TwoNodesAsync(h);

        await h.Service.ApplyAsync(mapId, 2, new MindmapEditOp[] { new SetOp { Id = a, Text = "A2" } });

        var rebased = (await h.Service.ApplyAsync(mapId, 2, new MindmapEditOp[] { new SetOp { Id = b, Text = "B2" } })).Value!;

        Assert.True(rebased.Success);
        Assert.Equal(4, rebased.Revision);
        Assert.Equal(3, rebased.BaseRevision);
        Assert.NotEqual(2, rebased.BaseRevision);
    }

    [Fact]
    public async Task Apply_RebasedBatch_UndoRestoresTheDocumentItActuallyLandedOn()
    {
        await using var h = new MindmapTestHarness();
        var (mapId, a, b) = await TwoNodesAsync(h);
        await h.Service.ApplyAsync(mapId, 2, new MindmapEditOp[] { new SetOp { Id = a, Text = "A2" } });

        var rebased = (await h.Service.ApplyAsync(mapId, 2, new MindmapEditOp[] { new SetOp { Id = b, Text = "B2" } })).Value!;
        Assert.True((await h.Service.RestoreAsync(mapId, rebased.Revision, rebased.Undo!)).Value!.Success);

        var reverted = await DocAsync(h, mapId);
        Assert.Equal("A2", Text(reverted.Elements.Single(e => e.Id == a)));
        Assert.NotEqual("B2", Text(reverted.Elements.Single(e => e.Id == b)));
    }

    [Fact]
    public async Task Restore_AfterSomebodyElseWrote_IsRefusedAndChangesNothing()
    {
        await using var h = new MindmapTestHarness();
        var (mapId, a, b) = await TwoNodesAsync(h);
        var edit = (await h.Service.ApplyAsync(mapId, 2, new MindmapEditOp[] { new SetOp { Id = a, Text = "A2" } })).Value!;

        await h.Service.ApplyAsync(mapId, edit.Revision, new MindmapEditOp[] { new SetOp { Id = b, Text = "B2" } });

        var stale = (await h.Service.RestoreAsync(mapId, edit.Revision, edit.Undo!)).Value!;

        Assert.False(stale.Success);
        Assert.Equal(MindmapEditErrorCode.RevConflict, stale.Error!.Code);
        var current = await DocAsync(h, mapId);
        Assert.Equal("A2", Text(current.Elements.Single(e => e.Id == a)));
        Assert.Equal("B2", Text(current.Elements.Single(e => e.Id == b)));
    }

    [Fact]
    public async Task Rename_AnswersWithAnUndoThatPutsTheOldTitleBack()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("Before", new[] { new MindmapNodeSpec { Ref = "n", Text = "N" } })).Value!;

        var renamed = (await h.Service.RenameAsync(map.Id, "After")).Value!;
        Assert.True(renamed.Success);
        Assert.Equal("After", renamed.Redo!.Title);
        Assert.Equal("Before", renamed.Undo!.Title);

        Assert.True((await h.Service.RestoreAsync(map.Id, renamed.Revision, renamed.Undo)).Value!.Success);

        var reverted = await DocAsync(h, map.Id);
        Assert.Equal("Before", reverted.Title);
        Assert.Equal("N", Text(reverted.Elements.Single()));
    }

    [Fact]
    public async Task Rename_ToTheTitleItAlreadyHas_CommitsNothingAndOffersNoUndo()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("Same")).Value!;

        var renamed = (await h.Service.RenameAsync(map.Id, "Same")).Value!;

        Assert.True(renamed.Success);
        Assert.Equal(map.Revision, renamed.Revision);
        Assert.Equal(renamed.Revision, renamed.BaseRevision);
        Assert.Null(renamed.Undo);
        Assert.Null(renamed.Redo);
    }

    [Fact]
    public async Task Rename_OfAMapThatIsGone_IsRefusedRatherThanThrown()
    {
        await using var h = new MindmapTestHarness();

        var renamed = await h.Service.RenameAsync("no-such-map", "X");

        Assert.True(renamed.IsSuccess);
        Assert.False(renamed.Value!.Success);
        Assert.Equal(MindmapEditErrorCode.NotFound, renamed.Value.Error!.Code);
    }

    [Fact]
    public async Task Restore_WithADeltaThatWouldStrandAnEdge_IsRefusedAndChangesNothing()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M", new[]
        {
            new MindmapNodeSpec { Ref = "root", Text = "Root", Children = new[] { new MindmapNodeSpec { Ref = "c", Text = "Child" } } },
        })).Value!;
        var before = await DocAsync(h, map.Id);
        var childId = before.Elements.Single(e => Text(e) == "Child").Id;

        var broken = new MindmapRestoreDelta { RemoveElementIds = new[] { childId } };
        var refused = (await h.Service.RestoreAsync(map.Id, before.Revision, broken)).Value!;

        Assert.False(refused.Success);
        var unchanged = await DocAsync(h, map.Id);
        Assert.Equal(before.Revision, unchanged.Revision);
        Assert.Equal(2, unchanged.Elements.Count);
        Assert.Single(unchanged.Edges);
    }

    [Fact]
    public async Task Restore_WithAnEmptyDelta_SucceedsWithoutMovingTheRevision()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M")).Value!;

        var restored = (await h.Service.RestoreAsync(map.Id, map.Revision, new MindmapRestoreDelta())).Value!;

        Assert.True(restored.Success);
        Assert.Equal(map.Revision, restored.Revision);
        Assert.Null(restored.Undo);
    }

    [Fact]
    public async Task Replace_OverAnExistingMap_MovesTheRevisionForwardAndIsUndoable()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("Original", new[] { new MindmapNodeSpec { Ref = "n", Text = "Keep" } })).Value!;
        var before = await DocAsync(h, map.Id);

        var incoming = before with { Title = "Imported", Revision = 1, Elements = new List<MindmapElement>(), Edges = new List<MindmapEdge>() };
        var replaced = (await h.Service.ReplaceAsync(incoming)).Value!;

        Assert.True(replaced.Success);
        Assert.True(replaced.Revision > before.Revision);
        Assert.Equal(before.Revision, replaced.BaseRevision);

        Assert.True((await h.Service.RestoreAsync(map.Id, replaced.Revision, replaced.Undo!)).Value!.Success);
        var reverted = await DocAsync(h, map.Id);
        Assert.Equal("Original", reverted.Title);
        Assert.Equal("Keep", Text(reverted.Elements.Single()));
    }

    [Fact]
    public async Task Replace_MakesABatchComposedBeforeItConflictRatherThanRebase()
    {
        await using var h = new MindmapTestHarness();
        var (mapId, a, _) = await TwoNodesAsync(h);
        var before = await DocAsync(h, mapId);

        var incoming = before with
        {
            Elements = before.Elements.Select(e => e.Id == a ? e with { Content = new TextContent { Text = "imported" } } : e).ToList(),
        };
        Assert.True((await h.Service.ReplaceAsync(incoming)).Value!.Success);

        var stale = (await h.Service.ApplyAsync(mapId, 2, new MindmapEditOp[] { new SetOp { Id = a, Text = "user typed this" } })).Value!;

        Assert.False(stale.Success);
        Assert.Equal(MindmapEditErrorCode.RevConflict, stale.Error!.Code);
        Assert.Contains(a, stale.Error.ContendedIds!);
    }

    [Fact]
    public async Task Replace_OfAMapThatDoesNotExistYet_ReplaysFromNothingWithItsTitle()
    {
        await using var h = new MindmapTestHarness();
        var source = (await h.Service.CreateAsync("Fresh", new[] { new MindmapNodeSpec { Ref = "n", Text = "N" } })).Value!;
        var document = await DocAsync(h, source.Id);

        await using var target = new MindmapTestHarness();
        var stored = (await target.Service.ReplaceAsync(document)).Value!;

        Assert.True(stored.Success);
        Assert.Equal(0, stored.BaseRevision);
        Assert.Equal("Fresh", stored.Redo!.Title);
    }

    [Fact]
    public async Task Replace_WithABrokenDocument_IsRefusedAndLeavesTheStoredMapAlone()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M", new[] { new MindmapNodeSpec { Ref = "n", Text = "Keep" } })).Value!;
        var before = await DocAsync(h, map.Id);

        var broken = before with
        {
            Edges = new List<MindmapEdge> { new() { Id = "e-bad", FromId = before.Elements.Single().Id, ToId = "not-here" } },
        };
        var refused = (await h.Service.ReplaceAsync(broken)).Value!;

        Assert.False(refused.Success);
        var unchanged = await DocAsync(h, map.Id);
        Assert.Equal(before.Revision, unchanged.Revision);
        Assert.Equal("Keep", Text(unchanged.Elements.Single()));
    }

    [Fact]
    public async Task Delete_RacingWriters_LeavesNoMapAndNoTornWrite()
    {
        await using var h = new MindmapTestHarness();
        var (mapId, a, _) = await TwoNodesAsync(h);

        var writes = Enumerable.Range(0, 20)
            .Select(i => h.Service.ApplyAsync(mapId, 2 + i, new MindmapEditOp[] { new SetOp { Id = a, Text = $"A{i}" } }))
            .ToList();
        var deletion = h.Service.DeleteAsync(mapId);

        await Task.WhenAll(writes);
        Assert.True((await deletion).IsSuccess);

        foreach (var write in writes)
        {
            var result = await write;
            Assert.True(result.IsSuccess);
            Assert.True(result.Value!.Success || result.Value.Error is not null);
        }

        Assert.False((await h.Service.GetAsync(mapId)).IsSuccess);
        Assert.DoesNotContain((await h.Service.ListAsync()).Value!, m => m.Id == mapId);
    }

    private static async Task<(string MapId, string A, string B)> TwoNodesAsync(MindmapTestHarness h)
    {
        var map = (await h.Service.CreateAsync("M")).Value!;
        var seed = (await h.Service.ApplyAsync(map.Id, 1, new MindmapEditOp[]
        {
            new AddNodesOp { Nodes = new[] { new MindmapNodeSpec { Ref = "a", Text = "A" }, new MindmapNodeSpec { Ref = "b", Text = "B" } } },
        })).Value!;
        return (map.Id, seed.CreatedIds["a"], seed.CreatedIds["b"]);
    }
}
