using Mnemo.Host.Lifecycle;
using Mnemo.Host.Notes;
using Xunit;

namespace Mnemo.Host.Tests.Lifecycle;

/// <summary>The file name character set is the same on every platform, not whatever the OS reports.</summary>
public sealed class PortableFileNameTests
{
    [Theory]
    [InlineData("Chapter 3: cells", "Chapter 3_ cells")]
    [InlineData("what? why*", "what_ why_")]
    [InlineData("say \"hi\" <b> | c", "say _hi_ _b_ _ c")]
    [InlineData("a/b\\c", "a_b_c")]
    [InlineData("tab\there\u0000x\u007f", "tab_here_x_")]
    [InlineData("Kanji stage 3", "Kanji stage 3")]
    [InlineData("Écrire à Zoë", "Écrire à Zoë")]
    public void ReplacesTheSameCharactersOnEveryPlatform(string input, string expected) =>
        Assert.Equal(expected, PortableFileName.ReplaceInvalidCharacters(input));

    [Fact]
    public void AnExportNameBuiltFromATitleLosesTheColon() =>
        Assert.Equal("Unit 2_ forces.pdf", NotePdfEndpoints.DownloadName("Unit 2: forces"));
}
