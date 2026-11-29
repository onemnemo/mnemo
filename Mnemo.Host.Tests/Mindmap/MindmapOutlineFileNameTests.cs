using Mnemo.Host.Mindmap;
using Xunit;

namespace Mnemo.Host.Tests.Mindmap;

public sealed class MindmapOutlineFileNameTests
{
    [Theory]
    [InlineData("NUL")]
    [InlineData("nul")]
    [InlineData("com3.old")]
    public void FallsBackOnAReservedDeviceName(string title) =>
        Assert.Equal("mindmap.md", MindmapEndpoints.OutlineFileName(title));

    [Fact]
    public void KeepsAnOrdinaryTitle() =>
        Assert.Equal("Kanji stage 3.md", MindmapEndpoints.OutlineFileName("Kanji stage 3"));

    [Fact]
    public void FallsBackOnAMissingTitle() =>
        Assert.Equal("mindmap.md", MindmapEndpoints.OutlineFileName(null));

    [Fact]
    public void FallsBackOnATitleThatSanitizesToNothingButWhitespace()
    {
        Assert.Equal("mindmap.md", MindmapEndpoints.OutlineFileName(". ."));
    }
}
