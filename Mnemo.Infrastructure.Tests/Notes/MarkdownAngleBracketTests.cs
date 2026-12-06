using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Notes.Markdown;

namespace Mnemo.Infrastructure.Tests.Notes;

public sealed class MarkdownAngleBracketTests
{
    private static string TextOf(Block block) =>
        string.Concat(block.Spans!.Select(s => s is TextSpan t ? t.Text : string.Empty));

    private static string[] Texts(string markdown) =>
        NoteBlockMarkdownConverter.Deserialize(markdown).Select(TextOf).ToArray();

    [Theory]
    [InlineData("Use List<T> for this")]
    [InlineData("A Vec<u8> buffer")]
    [InlineData("a<b>c")]
    [InlineData("Map<Key> then </Value> here")]
    public void TextThatLooksLikeATag_IsKept(string markdown)
    {
        Assert.Equal([markdown], Texts(markdown));
    }

    [Fact]
    public void GenericsAreKeptInEveryBlockOfADocument()
    {
        Assert.Equal(
            ["Option<T>", "item Vec<u8>", "Box<dyn Error>"],
            Texts("# Option<T>\n\n- item Vec<u8>\n\n> Box<dyn Error>"));
    }

    [Fact]
    public void TheTagsOfRealInlineHtml_AreStillDropped()
    {
        Assert.Equal(["a x b"], Texts("a <span>x</span> b"));
        Assert.Equal(["a bold c"], Texts("a <b>bold</b> c"));
        Assert.Equal(["one\ntwo"], Texts("one<br>two"));
        Assert.Equal(["ab"], Texts("a<img src=x>b"));
        Assert.Equal(["xz"], Texts("x<y/>z"));
        Assert.Equal(["ab"], Texts("a<!-- note -->b"));
    }

    [Fact]
    public void ATagWithNoPartner_IsKeptAsText()
    {
        Assert.Equal(["a <span> b"], Texts("a <span> b"));
    }

    [Fact]
    public void AnInlineTagClosedInALaterBlock_IsDropped()
    {
        Assert.Equal(["Head", "a start", "end b"], Texts("# Head\n\na <span>start\n\nend</span> b"));
    }

    [Fact]
    public void AReadmeBlockOfHtml_LeavesNoCloserBehind()
    {
        var joined = string.Join("|", Texts("<div align=\"center\">\n\n# Title\n\n</div>\n\n<details>\n\n<summary>More</summary>\n\nBody\n\n</details>"));

        Assert.DoesNotContain("</div>", joined);
        Assert.DoesNotContain("</details>", joined);
        Assert.Contains("Title", joined);
        Assert.Contains("Body", joined);
    }

    [Fact]
    public void ALinkWithADestinationInAngleBrackets_StaysALink()
    {
        var block = Assert.Single(NoteBlockMarkdownConverter.Deserialize("[doc](<my file.md>)"));

        Assert.Contains(block.Spans!, s => s is TextSpan { Text: "doc" } t && t.Style.LinkUrl == "my file.md");
    }

    [Fact]
    public void ATableCellKeepsAGeneric()
    {
        var table = Assert.Single(NoteBlockMarkdownConverter.Deserialize("| a | b |\n| --- | --- |\n| List<T> | x |"));

        Assert.Contains(table.Children!.SelectMany(r => r.Children!), cell => TextOf(cell) == "List<T>");
    }
}
