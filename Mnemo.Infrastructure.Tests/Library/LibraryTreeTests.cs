using Mnemo.Infrastructure.Services.Library;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Library;

public sealed class LibraryTreeTests
{
    private static readonly Dictionary<string, string?> Tree = new()
    {
        ["a"] = null,
        ["b"] = "a",
        ["c"] = "b",
        ["x"] = null,
    };

    [Theory]
    [InlineData("a", "a", true)]
    [InlineData("a", "c", true)]
    [InlineData("b", "c", true)]
    [InlineData("c", "a", false)]
    [InlineData("a", "x", false)]
    [InlineData("a", null, false)]
    [InlineData("a", "", false)]
    [InlineData("a", "missing", false)]
    public void Self_or_descendant_matches_the_tree(string folder, string? candidate, bool expected)
    {
        Assert.Equal(expected, LibraryTree.IsSelfOrDescendant(Tree, folder, candidate));
    }

    [Fact]
    public void A_corrupt_loop_that_never_reaches_the_folder_stops()
    {
        var loop = new Dictionary<string, string?> { ["p"] = "q", ["q"] = "p" };

        Assert.False(LibraryTree.IsSelfOrDescendant(loop, "other", "p"));
    }
}
