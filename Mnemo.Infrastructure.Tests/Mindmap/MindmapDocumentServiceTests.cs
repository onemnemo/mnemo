using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Mindmap;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Mindmap;

public sealed class MindmapDocumentServiceTests
{
    [Fact]
    public async Task Create_Empty_StartsAtRevisionOne()
    {
        await using var h = new MindmapTestHarness();
        var created = await h.Service.CreateAsync("Empty");

        Assert.True(created.IsSuccess);
        Assert.Equal(1, created.Value!.Revision);
        Assert.Empty(created.Value.Elements);
    }

    [Fact]
    public async Task Create_WithOutline_BuildsTree()
    {
        await using var h = new MindmapTestHarness();
        var outline = new List<MindmapNodeSpec>
        {
            new() { Text = "Root", Children = new List<MindmapNodeSpec> { new() { Text = "A" }, new() { Text = "B" } } },
        };

        var created = await h.Service.CreateAsync("Tree", outline);
        var doc = created.Value!;

        Assert.Equal(3, doc.Elements.Count);
        Assert.Equal(2, doc.Edges.Count(e => e.Kind == EdgeKind.Hierarchy));
    }

    [Fact]
    public async Task Add_NestedSubtree_FormsForest_AndReturnsIds()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M")).Value!;

        var result = (await h.Service.ApplyAsync(map.Id, map.Revision, new MindmapEditOp[]
        {
            new AddNodesOp
            {
                Nodes = new List<MindmapNodeSpec>
                {
                    new() { Ref = "root", Text = "Root", Children = new List<MindmapNodeSpec> { new() { Ref = "child", Text = "Child" } } },
                },
            },
        })).Value!;

        Assert.True(result.Success);
        Assert.Equal(2, result.Revision);
        Assert.Contains("root", result.CreatedIds.Keys);
        Assert.Contains("child", result.CreatedIds.Keys);

        var doc = (await h.Service.GetAsync(map.Id)).Value!;
        var childHierarchyParents = doc.Edges.Count(e => e.Kind == EdgeKind.Hierarchy && e.ToId == result.CreatedIds["child"]);
        Assert.Equal(1, childHierarchyParents); // exactly one hierarchy parent (forest invariant)
    }

    [Fact]
    public async Task Set_UpdatesText_AndMergesStyle()
    {
        await using var h = new MindmapTestHarness();
        var (map, ids) = await SeedAsync(h, new MindmapNodeSpec { Ref = "n", Text = "old" });

        await h.Service.ApplyAsync(map.Id, 2, new MindmapEditOp[]
        {
            new SetOp { Id = ids["n"], Text = "new", Style = new ElementStyle { Fill = "accent" } },
        });

        var node = (await h.Service.GetAsync(map.Id)).Value!.Elements.Single(e => e.Id == ids["n"]);
        Assert.Equal("new", ((TextContent)node.Content).Text);
        Assert.Equal("accent", node.Style!.Fill);
    }

    [Fact]
    public async Task Set_Content_WithRuns_RewritesTextFromTheRuns()
    {
        await using var h = new MindmapTestHarness();
        var (map, ids) = await SeedAsync(h, new MindmapNodeSpec { Ref = "n", Text = "old" });

        await h.Service.ApplyAsync(map.Id, 2, new MindmapEditOp[]
        {
            new SetOp
            {
                Id = ids["n"],
                Content = new TextContent
                {
                    Text = "whatever the client said",
                    Runs = new InlineSpan[] { new TextSpan("bo", new TextStyle(Bold: true)), new TextSpan("ld", new TextStyle(Bold: true)), new EquationSpan("x") },
                },
            },
        });

        var node = (await h.Service.GetAsync(map.Id)).Value!.Elements.Single(e => e.Id == ids["n"]);
        var content = Assert.IsType<TextContent>(node.Content);
        Assert.Equal("boldx", content.Text);
        // Adjacent runs of one style merge on the way in, the way a note's spans do.
        Assert.Equal(new InlineSpan[] { new TextSpan("bold", new TextStyle(Bold: true)), new EquationSpan("x") }, content.Runs);
    }

    [Fact]
    public async Task Set_Text_DropsTheRuns()
    {
        await using var h = new MindmapTestHarness();
        var (map, ids) = await SeedAsync(h, new MindmapNodeSpec
        {
            Ref = "n",
            Content = new TaskContent { Runs = new InlineSpan[] { new TextSpan("bold", new TextStyle(Bold: true)) } },
        });

        var seeded = (await h.Service.GetAsync(map.Id)).Value!.Elements.Single(e => e.Id == ids["n"]);
        Assert.Equal("bold", ((TaskContent)seeded.Content).Text);

        await h.Service.ApplyAsync(map.Id, 2, new MindmapEditOp[] { new SetOp { Id = ids["n"], Text = "plain" } });

        var node = (await h.Service.GetAsync(map.Id)).Value!.Elements.Single(e => e.Id == ids["n"]);
        var content = Assert.IsType<TaskContent>(node.Content);
        Assert.Equal("plain", content.Text);
        Assert.Null(content.Runs);
    }

    [Fact]
    public async Task Set_Content_WithEmptyRuns_GoesBackToPlain()
    {
        await using var h = new MindmapTestHarness();
        var (map, ids) = await SeedAsync(h, new MindmapNodeSpec { Ref = "n", Text = "old" });

        await h.Service.ApplyAsync(map.Id, 2, new MindmapEditOp[]
        {
            new SetOp { Id = ids["n"], Content = new TextContent { Text = "stale", Runs = new InlineSpan[] { new TextSpan("") } } },
        });

        var content = Assert.IsType<TextContent>((await h.Service.GetAsync(map.Id)).Value!.Elements.Single(e => e.Id == ids["n"]).Content);
        Assert.Equal(string.Empty, content.Text);
        Assert.Null(content.Runs);
    }

    [Fact]
    public async Task AddElement_WithRuns_RewritesText()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M")).Value!;

        var result = (await h.Service.ApplyAsync(map.Id, map.Revision, new MindmapEditOp[]
        {
            new AddElementOp
            {
                Ref = "s",
                Kind = ElementKind.Shape,
                X = 0,
                Y = 0,
                Content = new ShapeContent { Text = "", Runs = new InlineSpan[] { new TextSpan("if", new TextStyle(Italic: true)) } },
            },
        })).Value!;

        var shape = (await h.Service.GetAsync(map.Id)).Value!.Elements.Single(e => e.Id == result.CreatedIds["s"]);
        Assert.Equal("if", ((ShapeContent)shape.Content).Text);
    }

    [Fact]
    public async Task Set_ClearStyle_RemovesOverride()
    {
        await using var h = new MindmapTestHarness();
        var (map, ids) = await SeedAsync(h, new MindmapNodeSpec { Ref = "n", Text = "n" });

        await h.Service.ApplyAsync(map.Id, 2, new MindmapEditOp[]
        {
            new SetOp { Id = ids["n"], Style = new ElementStyle { Fill = "accent", NodeShape = NodeShape.Pill } },
        });
        await h.Service.ApplyAsync(map.Id, 3, new MindmapEditOp[]
        {
            new SetOp { Id = ids["n"], ClearStyle = true },
        });

        var node = (await h.Service.GetAsync(map.Id)).Value!.Elements.Single(e => e.Id == ids["n"]);
        Assert.Null(node.Style);
    }

    [Fact]
    public async Task Set_ClearStyleWithNewStyle_ReplacesInsteadOfMerging()
    {
        await using var h = new MindmapTestHarness();
        var (map, ids) = await SeedAsync(h, new MindmapNodeSpec { Ref = "n", Text = "n" });

        await h.Service.ApplyAsync(map.Id, 2, new MindmapEditOp[]
        {
            new SetOp { Id = ids["n"], Style = new ElementStyle { Fill = "accent", Stroke = "stroke" } },
        });
        await h.Service.ApplyAsync(map.Id, 3, new MindmapEditOp[]
        {
            new SetOp { Id = ids["n"], ClearStyle = true, Style = new ElementStyle { Fill = "palette.2" } },
        });

        var node = (await h.Service.GetAsync(map.Id)).Value!.Elements.Single(e => e.Id == ids["n"]);
        Assert.Equal("palette.2", node.Style!.Fill);
        Assert.Null(node.Style.Stroke);
    }

    [Fact]
    public async Task Move_Reparent_RejectedWhenCyclic()
    {
        await using var h = new MindmapTestHarness();
        var (map, ids) = await SeedAsync(h, new MindmapNodeSpec
        {
            Ref = "a",
            Text = "A",
            Children = new List<MindmapNodeSpec> { new() { Ref = "b", Text = "B" } },
        });

        var result = (await h.Service.ApplyAsync(map.Id, 2, new MindmapEditOp[]
        {
            new MoveOp { Id = ids["a"], Under = ids["b"] },
        })).Value!;

        Assert.False(result.Success);
        Assert.Equal(MindmapEditErrorCode.WouldCycle, result.Error!.Code);
    }

    [Fact]
    public async Task Move_Reposition_PinsNode()
    {
        await using var h = new MindmapTestHarness();
        var (map, ids) = await SeedAsync(h, new MindmapNodeSpec { Ref = "n", Text = "n" });

        await h.Service.ApplyAsync(map.Id, 2, new MindmapEditOp[]
        {
            new MoveOp { Id = ids["n"], X = 120, Y = 40 },
        });

        var node = (await h.Service.GetAsync(map.Id)).Value!.Elements.Single(e => e.Id == ids["n"]);
        Assert.Equal(120, node.X);
        Assert.True(node.Pinned);
    }

    [Fact]
    public async Task Move_Reposition_LeavesTheNodeUnpinnedWhenTheMoveSaysItGuessed()
    {
        // How a layout pass reports where things landed. Without it an arrange would pin the whole
        // map, and every arrange after it would have nothing left it was allowed to move.
        await using var h = new MindmapTestHarness();
        var (map, ids) = await SeedAsync(h, new MindmapNodeSpec { Ref = "n", Text = "n" });

        await h.Service.ApplyAsync(map.Id, 2, new MindmapEditOp[]
        {
            new MoveOp { Id = ids["n"], X = 120, Y = 40, Pin = false },
        });

        var node = (await h.Service.GetAsync(map.Id)).Value!.Elements.Single(e => e.Id == ids["n"]);
        Assert.Equal(120, node.X);
        Assert.False(node.Pinned);
    }

    [Fact]
    public async Task AddNodes_PlacesWithoutPinningWhenTheSpecSaysSo()
    {
        // A new child has to be given somewhere to land or it appears on top of its parent, and that
        // guess should not outrank the layout the way a spot someone dragged it to does.
        await using var h = new MindmapTestHarness();
        var (map, ids) = await SeedAsync(h, new MindmapNodeSpec { Ref = "p", Text = "p" });

        var result = (await h.Service.ApplyAsync(map.Id, 2, new MindmapEditOp[]
        {
            new AddNodesOp
            {
                Under = ids["p"],
                Nodes = new List<MindmapNodeSpec>
                {
                    new() { Ref = "guessed", X = 10, Y = 20, Pin = false },
                    new() { Ref = "chosen", X = 30, Y = 40 },
                },
            },
        })).Value!;

        var doc = (await h.Service.GetAsync(map.Id)).Value!;
        var guessed = doc.Elements.Single(e => e.Id == result.CreatedIds["guessed"]);
        var chosen = doc.Elements.Single(e => e.Id == result.CreatedIds["chosen"]);

        Assert.Equal((10, 20), (guessed.X, guessed.Y));
        Assert.False(guessed.Pinned);
        Assert.True(chosen.Pinned);
    }

    [Fact]
    public async Task AddNodes_WritesTheStyleTheSpecCarries()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("m")).Value!;

        var result = (await h.Service.ApplyAsync(map.Id, map.Revision, new MindmapEditOp[]
        {
            new AddNodesOp
            {
                Nodes = new List<MindmapNodeSpec>
                {
                    new() { Ref = "styled", Text = "s", X = 0, Y = 0, Style = new ElementStyle { NodeShape = NodeShape.Pill } },
                    new() { Ref = "bare", Text = "b", X = 0, Y = 80 },
                    new() { Ref = "empty", Text = "e", X = 0, Y = 160, Style = new ElementStyle() },
                },
            },
        })).Value!;

        var doc = (await h.Service.GetAsync(map.Id)).Value!;
        Assert.Equal(NodeShape.Pill, doc.Elements.Single(e => e.Id == result.CreatedIds["styled"]).Style?.NodeShape);
        Assert.Null(doc.Elements.Single(e => e.Id == result.CreatedIds["bare"]).Style);
        Assert.Null(doc.Elements.Single(e => e.Id == result.CreatedIds["empty"]).Style);
    }

    [Fact]
    public async Task AddNodes_WritesTheLineStyleAndLabelTheSpecCarries()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("m")).Value!;

        var result = (await h.Service.ApplyAsync(map.Id, map.Revision, new MindmapEditOp[]
        {
            new AddNodesOp
            {
                Nodes = new List<MindmapNodeSpec>
                {
                    new()
                    {
                        Ref = "p",
                        Text = "p",
                        Children = new List<MindmapNodeSpec>
                        {
                            new() { Ref = "styled", Text = "s", EdgeStyle = new EdgeStyle { Line = LineStyle.Dashed }, EdgeLabel = "via" },
                            new() { Ref = "bare", Text = "b", EdgeStyle = new EdgeStyle() },
                        },
                    },
                },
            },
        })).Value!;

        var doc = (await h.Service.GetAsync(map.Id)).Value!;
        var styled = doc.Edges.Single(e => e.ToId == result.CreatedIds["styled"]);
        var bare = doc.Edges.Single(e => e.ToId == result.CreatedIds["bare"]);
        Assert.Equal(LineStyle.Dashed, styled.Style?.Line);
        Assert.Equal("via", styled.Label);
        Assert.Null(bare.Style);
        Assert.Null(bare.Label);
    }

    [Fact]
    public async Task Delete_CascadesSubtree_AndEchoesCount()
    {
        await using var h = new MindmapTestHarness();
        var (map, ids) = await SeedAsync(h, new MindmapNodeSpec
        {
            Ref = "a",
            Children = new List<MindmapNodeSpec>
            {
                new() { Ref = "b", Children = new List<MindmapNodeSpec> { new() { Ref = "c" } } },
            },
        });

        var result = (await h.Service.ApplyAsync(map.Id, 2, new MindmapEditOp[]
        {
            new DeleteOp { Ids = new[] { ids["a"] } },
        })).Value!;

        Assert.True(result.Success);
        Assert.Equal(3, result.DeletedCount);
        Assert.Empty((await h.Service.GetAsync(map.Id)).Value!.Elements);
    }

    [Fact]
    public async Task Link_Then_Unlink_RemovesEdge()
    {
        await using var h = new MindmapTestHarness();
        var (map, ids) = await SeedAsync(h,
            new MindmapNodeSpec { Ref = "a" }, new MindmapNodeSpec { Ref = "b" });

        var linked = (await h.Service.ApplyAsync(map.Id, 2, new MindmapEditOp[]
        {
            new LinkOp { Ref = "l", A = ids["a"], B = ids["b"], Label = "relates" },
        })).Value!;
        var edgeId = linked.CreatedIds["l"];

        Assert.Single((await h.Service.GetAsync(map.Id)).Value!.Edges, e => e.Kind == EdgeKind.Link);

        await h.Service.ApplyAsync(map.Id, 3, new MindmapEditOp[] { new UnlinkOp { EdgeId = edgeId } });

        Assert.DoesNotContain((await h.Service.GetAsync(map.Id)).Value!.Edges, e => e.Kind == EdgeKind.Link);
    }

    [Fact]
    public async Task Set_TextShorthand_PreservesTypedNodeContent()
    {
        await using var h = new MindmapTestHarness();
        var (map, ids) = await SeedAsync(h, new MindmapNodeSpec { Ref = "n" });

        // Turn the node into a completed task, then edit its label via the text shorthand.
        await h.Service.ApplyAsync(map.Id, 2, new MindmapEditOp[]
        {
            new SetOp { Id = ids["n"], Content = new TaskContent { Text = "old", Done = true } },
        });
        await h.Service.ApplyAsync(map.Id, 3, new MindmapEditOp[]
        {
            new SetOp { Id = ids["n"], Text = "buy milk" },
        });

        var node = (await h.Service.GetAsync(map.Id)).Value!.Elements.Single(e => e.Id == ids["n"]);
        var task = Assert.IsType<TaskContent>(node.Content);
        Assert.Equal("buy milk", task.Text);
        Assert.True(task.Done); // editing the label must not drop the task's Done state
    }

    [Fact]
    public async Task Set_ConvertNodeContentKind_KeepsNodeKind()
    {
        await using var h = new MindmapTestHarness();
        var (map, ids) = await SeedAsync(h, new MindmapNodeSpec { Ref = "n", Text = "x" });

        var result = (await h.Service.ApplyAsync(map.Id, 2, new MindmapEditOp[]
        {
            new SetOp { Id = ids["n"], Content = new CodeContent { Source = "print()", Language = "py" } },
        })).Value!;

        Assert.True(result.Success);
        var node = (await h.Service.GetAsync(map.Id)).Value!.Elements.Single(e => e.Id == ids["n"]);
        Assert.Equal(ElementKind.Node, node.Kind);
        Assert.IsType<CodeContent>(node.Content);
    }

    [Fact]
    public async Task Set_ResizesElement()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M")).Value!;
        var seed = (await h.Service.ApplyAsync(map.Id, map.Revision, new MindmapEditOp[]
        {
            new AddElementOp { Ref = "f", Kind = ElementKind.Frame, X = 0, Y = 0, Width = 200, Height = 120, Content = new FrameContent { Title = "G" } },
        })).Value!;
        var id = seed.CreatedIds["f"];

        await h.Service.ApplyAsync(map.Id, 2, new MindmapEditOp[]
        {
            new SetOp { Id = id, Width = 360, Height = 240 },
        });

        var frame = (await h.Service.GetAsync(map.Id)).Value!.Elements.Single(e => e.Id == id);
        Assert.Equal(360, frame.Width);
        Assert.Equal(240, frame.Height);
    }

    [Fact]
    public async Task SetEdge_UpdatesLabelAndStyle_Merging()
    {
        await using var h = new MindmapTestHarness();
        var (map, ids) = await SeedAsync(h,
            new MindmapNodeSpec { Ref = "a" }, new MindmapNodeSpec { Ref = "b" });
        var linked = (await h.Service.ApplyAsync(map.Id, 2, new MindmapEditOp[]
        {
            new LinkOp { Ref = "l", A = ids["a"], B = ids["b"] },
        })).Value!;
        var edgeId = linked.CreatedIds["l"];

        // A label + line style, then a separately merged end cap: all three should survive.
        await h.Service.ApplyAsync(map.Id, 3, new MindmapEditOp[]
        {
            new SetEdgeOp { EdgeId = edgeId, Label = "flows to", Style = new EdgeStyle { Line = LineStyle.Dashed } },
        });
        await h.Service.ApplyAsync(map.Id, 4, new MindmapEditOp[]
        {
            new SetEdgeOp { EdgeId = edgeId, Style = new EdgeStyle { EndCap = ArrowCap.Arrow } },
        });

        var edge = (await h.Service.GetAsync(map.Id)).Value!.Edges.Single(e => e.Id == edgeId);
        Assert.Equal("flows to", edge.Label);
        Assert.Equal(LineStyle.Dashed, edge.Style!.Line);
        Assert.Equal(ArrowCap.Arrow, edge.Style!.EndCap);
    }

    [Fact]
    public async Task SetEdge_ClearStyle_RemovesOverride()
    {
        await using var h = new MindmapTestHarness();
        var (map, ids) = await SeedAsync(h,
            new MindmapNodeSpec { Ref = "a" }, new MindmapNodeSpec { Ref = "b" });
        var linked = (await h.Service.ApplyAsync(map.Id, 2, new MindmapEditOp[]
        {
            new LinkOp { Ref = "l", A = ids["a"], B = ids["b"], Style = new EdgeStyle { Line = LineStyle.Dotted } },
        })).Value!;
        var edgeId = linked.CreatedIds["l"];

        await h.Service.ApplyAsync(map.Id, 3, new MindmapEditOp[]
        {
            new SetEdgeOp { EdgeId = edgeId, ClearStyle = true },
        });

        var edge = (await h.Service.GetAsync(map.Id)).Value!.Edges.Single(e => e.Id == edgeId);
        Assert.Null(edge.Style);
    }

    [Fact]
    public async Task SetEdge_NotFound_Rejected()
    {
        await using var h = new MindmapTestHarness();
        var (map, _) = await SeedAsync(h, new MindmapNodeSpec { Ref = "a" });

        var result = (await h.Service.ApplyAsync(map.Id, 2, new MindmapEditOp[]
        {
            new SetEdgeOp { EdgeId = "zzzz", Style = new EdgeStyle { Line = LineStyle.Dashed } },
        })).Value!;

        Assert.False(result.Success);
        Assert.Equal(MindmapEditErrorCode.NotFound, result.Error!.Code);
    }

    [Fact]
    public async Task Link_SelfLink_Rejected()
    {
        await using var h = new MindmapTestHarness();
        var (map, ids) = await SeedAsync(h, new MindmapNodeSpec { Ref = "a" });

        var result = (await h.Service.ApplyAsync(map.Id, 2, new MindmapEditOp[]
        {
            new LinkOp { A = ids["a"], B = ids["a"] },
        })).Value!;

        Assert.False(result.Success);
        Assert.Equal(MindmapEditErrorCode.InvalidOperation, result.Error!.Code);
        Assert.DoesNotContain((await h.Service.GetAsync(map.Id)).Value!.Edges, e => e.Kind == EdgeKind.Link);
    }

    [Fact]
    public async Task AddElement_Shape_CreatesFreeElement()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M")).Value!;

        var result = (await h.Service.ApplyAsync(map.Id, map.Revision, new MindmapEditOp[]
        {
            new AddElementOp { Ref = "s", Kind = ElementKind.Shape, X = 10, Y = 20, Content = new ShapeContent { Shape = ShapeType.Hexagon, Text = "recrystallize" } },
        })).Value!;

        var shape = (await h.Service.GetAsync(map.Id)).Value!.Elements.Single(e => e.Id == result.CreatedIds["s"]);
        Assert.Equal(ElementKind.Shape, shape.Kind);
        Assert.Equal(ShapeType.Hexagon, ((ShapeContent)shape.Content).Shape);
    }

    [Fact]
    public async Task Frame_AddsMembers()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M")).Value!;
        var seed = (await h.Service.ApplyAsync(map.Id, 1, new MindmapEditOp[]
        {
            new AddNodesOp { Nodes = new List<MindmapNodeSpec> { new() { Ref = "n" } } },
            new AddElementOp { Ref = "f", Kind = ElementKind.Frame, Content = new FrameContent { Title = "Group" } },
        })).Value!;

        await h.Service.ApplyAsync(map.Id, 2, new MindmapEditOp[]
        {
            new FrameOp { Id = seed.CreatedIds["f"], Add = new[] { seed.CreatedIds["n"] } },
        });

        var frame = (await h.Service.GetAsync(map.Id)).Value!.Elements.Single(e => e.Id == seed.CreatedIds["f"]);
        Assert.Contains(seed.CreatedIds["n"], ((FrameContent)frame.Content).ChildIds);
    }

    [Fact]
    public async Task Move_Frame_TranslatesMembers_PinsMemberNodes_AndLeavesNonMembers()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M")).Value!;
        var seed = (await h.Service.ApplyAsync(map.Id, 1, new MindmapEditOp[]
        {
            new AddElementOp { Ref = "s", Kind = ElementKind.Shape, X = 100, Y = 100, Content = new ShapeContent { Shape = ShapeType.Rectangle } },
            new AddElementOp { Ref = "o", Kind = ElementKind.Shape, X = 400, Y = 400, Content = new ShapeContent { Shape = ShapeType.Ellipse } },
            new AddNodesOp { Nodes = new List<MindmapNodeSpec> { new() { Ref = "n" } } },
            new AddElementOp { Ref = "f", Kind = ElementKind.Frame, X = 50, Y = 50, Content = new FrameContent { Title = "G" } },
        })).Value!;

        // A member shape and an unpinned member node; the frame moves by a (+100, +100) delta.
        await h.Service.ApplyAsync(map.Id, 2, new MindmapEditOp[]
        {
            new FrameOp { Id = seed.CreatedIds["f"], Add = new[] { seed.CreatedIds["s"], seed.CreatedIds["n"] } },
        });
        await h.Service.ApplyAsync(map.Id, 3, new MindmapEditOp[]
        {
            new MoveOp { Id = seed.CreatedIds["f"], X = 150, Y = 150 },
        });

        var doc = (await h.Service.GetAsync(map.Id)).Value!;
        var shape = doc.Elements.Single(e => e.Id == seed.CreatedIds["s"]);
        var node = doc.Elements.Single(e => e.Id == seed.CreatedIds["n"]);
        var outside = doc.Elements.Single(e => e.Id == seed.CreatedIds["o"]);

        Assert.Equal((200, 200), (shape.X, shape.Y));      // member shape shifted by the delta
        Assert.Equal((100, 100), (node.X, node.Y));        // member node started at origin, shifted + pinned
        Assert.True(node.Pinned);
        Assert.Equal((400, 400), (outside.X, outside.Y));  // non-member untouched
    }

    [Fact]
    public async Task StyleSubtree_AppliesToRootAndDescendants()
    {
        await using var h = new MindmapTestHarness();
        var (map, ids) = await SeedAsync(h, new MindmapNodeSpec
        {
            Ref = "a",
            Children = new List<MindmapNodeSpec> { new() { Ref = "b" } },
        });

        await h.Service.ApplyAsync(map.Id, 2, new MindmapEditOp[]
        {
            new StyleSubtreeOp { Root = ids["a"], Style = new ElementStyle { Fill = "palette.2" } },
        });

        var doc = (await h.Service.GetAsync(map.Id)).Value!;
        Assert.Equal("palette.2", doc.Elements.Single(e => e.Id == ids["a"]).Style!.Fill);
        Assert.Equal("palette.2", doc.Elements.Single(e => e.Id == ids["b"]).Style!.Fill);
    }

    [Fact]
    public async Task Layout_SetsClusterSettings()
    {
        await using var h = new MindmapTestHarness();
        var (map, ids) = await SeedAsync(h, new MindmapNodeSpec { Ref = "a" });

        await h.Service.ApplyAsync(map.Id, 2, new MindmapEditOp[]
        {
            new LayoutOp { Root = ids["a"], Algorithm = MindmapLayoutAlgorithms.TreeDown },
        });

        var cluster = (await h.Service.GetAsync(map.Id)).Value!.Clusters.Single();
        Assert.Equal(ids["a"], cluster.RootId);
        Assert.Equal(MindmapLayoutAlgorithms.TreeDown, cluster.LayoutAlgorithm);
    }

    [Fact]
    public async Task Set_ContentKindMismatch_ReturnsBadContentType()
    {
        await using var h = new MindmapTestHarness();
        var (map, ids) = await SeedAsync(h, new MindmapNodeSpec { Ref = "n" });

        var result = (await h.Service.ApplyAsync(map.Id, 2, new MindmapEditOp[]
        {
            new SetOp { Id = ids["n"], Content = new FrameContent { Title = "no" } },
        })).Value!;

        Assert.Equal(MindmapEditErrorCode.BadContentType, result.Error!.Code);
    }

    [Fact]
    public async Task AddElement_WithNodeKind_ReturnsBadContentType()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M")).Value!;

        var result = (await h.Service.ApplyAsync(map.Id, map.Revision, new MindmapEditOp[]
        {
            new AddElementOp { Kind = ElementKind.Node, Content = new TextContent { Text = "x" } },
        })).Value!;

        Assert.Equal(MindmapEditErrorCode.BadContentType, result.Error!.Code);
    }

    [Fact]
    public async Task Set_MissingElement_ReturnsNotFound()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M")).Value!;

        var result = (await h.Service.ApplyAsync(map.Id, map.Revision, new MindmapEditOp[]
        {
            new SetOp { Id = "zzzz", Text = "x" },
        })).Value!;

        Assert.Equal(MindmapEditErrorCode.NotFound, result.Error!.Code);
    }

    [Fact]
    public async Task Apply_AheadRevision_ReturnsRevConflict()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M")).Value!;

        var result = (await h.Service.ApplyAsync(map.Id, 99, new MindmapEditOp[]
        {
            new AddNodesOp { Nodes = new List<MindmapNodeSpec> { new() { Text = "x" } } },
        })).Value!;

        Assert.Equal(MindmapEditErrorCode.RevConflict, result.Error!.Code);
    }

    [Fact]
    public async Task Batch_IsTransactional_NothingPersistsWhenAnOpFails()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M")).Value!;

        var result = (await h.Service.ApplyAsync(map.Id, map.Revision, new MindmapEditOp[]
        {
            new AddNodesOp { Nodes = new List<MindmapNodeSpec> { new() { Text = "survivor?" } } },
            new SetOp { Id = "missing", Text = "boom" },
        })).Value!;

        Assert.False(result.Success);
        Assert.Equal(1, result.Error!.FailedOpIndex);

        var doc = (await h.Service.GetAsync(map.Id)).Value!;
        Assert.Equal(1, doc.Revision); // unchanged
        Assert.Empty(doc.Elements);    // the first op did not persist
    }

    [Fact]
    public async Task EmptyAddOp_ReturnsInvalidOperation()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M")).Value!;

        var result = (await h.Service.ApplyAsync(map.Id, map.Revision, new MindmapEditOp[]
        {
            new AddNodesOp { Nodes = new List<MindmapNodeSpec>() },
        })).Value!;

        Assert.Equal(MindmapEditErrorCode.InvalidOperation, result.Error!.Code);
    }

    [Fact]
    public async Task AddedNodeText_IsSearchableInStore()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("M")).Value!;

        await h.Service.ApplyAsync(map.Id, map.Revision, new MindmapEditOp[]
        {
            new AddNodesOp { Nodes = new List<MindmapNodeSpec> { new() { Text = "volcano" } } },
        });

        var hits = await h.Store.SearchAsync(map.Id, "volcano", 10);
        Assert.Single(hits);
    }

    /// <summary>Creates a map and applies one floating add of the given specs, returning the ref→id map.</summary>
    private static async Task<(MindmapDocument Map, IReadOnlyDictionary<string, string> Ids)> SeedAsync(
        MindmapTestHarness h, params MindmapNodeSpec[] specs)
    {
        var map = (await h.Service.CreateAsync("M")).Value!;
        var result = (await h.Service.ApplyAsync(map.Id, map.Revision, new MindmapEditOp[]
        {
            new AddNodesOp { Nodes = specs },
        })).Value!;
        return (map, result.CreatedIds);
    }
}
