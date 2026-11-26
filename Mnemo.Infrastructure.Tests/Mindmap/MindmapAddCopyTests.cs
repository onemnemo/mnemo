using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Mindmap;
using Mnemo.Infrastructure.Services.Mindmap;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Mindmap;

/// <summary>What an add op has to carry for a paste to arrive as the branch it was copied from.</summary>
public sealed class MindmapAddCopyTests
{
    private static AddNodesOp ParseAdd(string json)
    {
        Assert.True(MindmapOpParser.TryParse(JsonDocument.Parse(json).RootElement, out var ops, out var error, out _), error);
        return Assert.IsType<AddNodesOp>(ops.Single());
    }

    [Fact]
    public void Parse_AddCarriesLinksBetweenItsRefs()
    {
        var add = ParseAdd("""
            [{ "op": "add", "nodes": [ { "ref": "a", "t": "a" }, { "ref": "b", "t": "b" } ],
               "links": [ { "a": "a", "b": "b", "label": "see", "style": { "line": "dashed" } } ] }]
            """);

        var link = Assert.Single(add.Links);
        Assert.Equal("a", link.A);
        Assert.Equal("b", link.B);
        Assert.Equal("see", link.Label);
        Assert.Equal(LineStyle.Dashed, link.Style?.Line);
    }

    [Fact]
    public void Parse_AddWithoutLinksHasNone()
    {
        Assert.Empty(ParseAdd("""[{ "op": "add", "nodes": [ { "t": "a" } ] }]""").Links);
    }

    [Fact]
    public void Parse_AddLinkWithoutBothEndsFails()
    {
        var json = JsonDocument.Parse("""[{ "op": "add", "nodes": [ { "ref": "a", "t": "a" } ], "links": [ { "a": "a" } ] }]""").RootElement;
        Assert.False(MindmapOpParser.TryParse(json, out _, out _, out var index));
        Assert.Equal(0, index);
    }

    [Fact]
    public async Task AddNodes_DrawsLinksBetweenTheNodesItMakes()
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
                        Children = new List<MindmapNodeSpec> { new() { Ref = "x", Text = "x" }, new() { Ref = "y", Text = "y" } },
                    },
                },
                Links = new List<MindmapLinkSpec>
                {
                    new() { A = "x", B = "y", Label = "see", Style = new EdgeStyle { Line = LineStyle.Dotted } },
                },
            },
        })).Value!;

        Assert.True(result.Success);
        var doc = (await h.Service.GetAsync(map.Id)).Value!;
        var link = Assert.Single(doc.Edges, e => e.Kind == EdgeKind.Link);
        Assert.Equal(result.CreatedIds["x"], link.FromId);
        Assert.Equal(result.CreatedIds["y"], link.ToId);
        Assert.Equal("see", link.Label);
        Assert.Equal(LineStyle.Dotted, link.Style?.Line);
    }

    [Fact]
    public async Task AddNodes_LinkNamesOnlyItsOwnRefs()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("m")).Value!;

        // The first op makes "x", but a link in the second names only what the second makes.
        var result = (await h.Service.ApplyAsync(map.Id, map.Revision, new MindmapEditOp[]
        {
            new AddNodesOp { Nodes = new List<MindmapNodeSpec> { new() { Ref = "x", Text = "x" } } },
            new AddNodesOp
            {
                Nodes = new List<MindmapNodeSpec> { new() { Ref = "y", Text = "y" } },
                Links = new List<MindmapLinkSpec> { new() { A = "x", B = "y" } },
            },
        })).Value!;

        Assert.False(result.Success);
        Assert.Equal(MindmapEditErrorCode.InvalidOperation, result.Error!.Code);
        Assert.Empty((await h.Service.GetAsync(map.Id)).Value!.Elements);
    }

    [Fact]
    public void Parse_NodeCarriesItsCollapsedFlag()
    {
        var add = ParseAdd("""[{ "op": "add", "nodes": [ { "t": "p", "collapsed": true, "c": [ { "t": "c" } ] } ] }]""");

        Assert.True(add.Nodes.Single().Collapsed);
        Assert.Null(add.Nodes.Single().Children.Single().Collapsed);
    }

    [Fact]
    public async Task AddNodes_KeepsACollapsedNodeCollapsed()
    {
        await using var h = new MindmapTestHarness();
        var map = (await h.Service.CreateAsync("m")).Value!;

        var result = (await h.Service.ApplyAsync(map.Id, map.Revision, new MindmapEditOp[]
        {
            new AddNodesOp
            {
                Nodes = new List<MindmapNodeSpec>
                {
                    new() { Ref = "folded", Text = "f", Collapsed = true, Children = new List<MindmapNodeSpec> { new() { Ref = "open", Text = "o" } } },
                },
            },
        })).Value!;

        var doc = (await h.Service.GetAsync(map.Id)).Value!;
        Assert.True(doc.Elements.Single(e => e.Id == result.CreatedIds["folded"]).Collapsed);
        Assert.False(doc.Elements.Single(e => e.Id == result.CreatedIds["open"]).Collapsed);
    }
}
