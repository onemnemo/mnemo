using Mnemo.Core.Models.Mindmap;
using Mnemo.Host.Mindmap;
using Xunit;

namespace Mnemo.Host.Tests.Mindmap;

public sealed class MindmapArrangeMalformedGraphTests
{
    [Fact]
    public async Task ACycleUnderARootIsWalkedOnceRatherThanForever()
    {
        var document = Document(
            Nodes("root", "a", "b"),
            Edge("e1", "root", "a"),
            Edge("e2", "a", "b"),
            Edge("e3", "b", "a"));

        var moved = MovedIds(await ArrangeAsync(document));

        Assert.Equal(moved.Distinct().Count(), moved.Count);
        Assert.All(moved, id => Assert.Contains(id, new[] { "root", "a", "b" }));
    }

    [Fact]
    public async Task AClosedCycleWithNoRootArrangesNothingInsteadOfHanging()
    {
        var document = Document(
            Nodes("a", "b"),
            Edge("e1", "a", "b"),
            Edge("e2", "b", "a"));

        var ops = await ArrangeAsync(document);

        Assert.Empty(ops);
    }

    [Fact]
    public async Task ADuplicateElementIdIsToleratedRatherThanThrown()
    {
        var document = Document(
            new[] { Node("root"), Node("a"), Node("a") },
            Edge("e1", "root", "a"));

        var ops = await ArrangeAsync(document);

        Assert.NotEmpty(ops);
    }

    [Fact]
    public async Task ANodeTwoRootsReachIsLaidOutUnderOneOfThem()
    {
        var document = Document(
            Nodes("r1", "r2", "shared", "leaf"),
            Edge("e1", "r1", "shared"),
            Edge("e2", "r2", "shared"),
            Edge("e3", "shared", "leaf"));

        var moved = MovedIds(await ArrangeAsync(document));

        Assert.Contains("leaf", moved);
        Assert.Equal(moved.Distinct().Count(), moved.Count);
    }

    [Fact]
    public async Task AnEdgeNamingANodeThatIsNotThereIsIgnored()
    {
        var document = Document(
            Nodes("root", "a"),
            Edge("e1", "root", "a"),
            Edge("e2", "root", "missing"),
            Edge("e3", "gone", "a"));

        var ops = await ArrangeAsync(document);

        Assert.NotEmpty(ops);
    }

    private static async Task<IReadOnlyList<MindmapEditOp>> ArrangeAsync(MindmapDocument document)
    {
        await using var h = new MindmapHostHarness();
        return await MindmapArrange.ComputeAsync(
            document,
            new Dictionary<string, MindmapArrangeSize>(StringComparer.Ordinal),
            null,
            h.Layout,
            CancellationToken.None);
    }

    private static List<string> MovedIds(IReadOnlyList<MindmapEditOp> ops) =>
        ops.OfType<MoveOp>().Select(op => op.Id).ToList();

    private static MindmapDocument Document(IReadOnlyList<MindmapElement> elements, params MindmapEdge[] edges) =>
        new() { Id = Guid.NewGuid().ToString(), Elements = elements, Edges = edges };

    private static MindmapElement[] Nodes(params string[] ids) => ids.Select(Node).ToArray();

    private static MindmapElement Node(string id) =>
        new() { Id = id, Kind = ElementKind.Node, Content = new TextContent { Text = id } };

    private static MindmapEdge Edge(string id, string from, string to) =>
        new() { Id = id, FromId = from, ToId = to, Kind = EdgeKind.Hierarchy };
}
