using System.Threading.Tasks;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

[Collection(AnkiPackageFixture.TestCollection)]
public sealed class FlashcardAnkiBlockBreakTests
{
    [Theory]
    [InlineData("word<div>line two</div>", "word\nline two")]
    [InlineData("<div>first</div>after", "first\nafter")]
    [InlineData("a<p>b</p>c<h2>d</h2><blockquote>e</blockquote>f", "a\nb\nc\nd\ne\nf")]
    [InlineData("a<ul><li>b</li><li>c</li></ul>d", "a\nb\nc\nd")]
    [InlineData("a<div>b<div>c</div></div>d", "a\nb\nc\nd")]
    [InlineData("<div><div>a</div></div><div>b</div>", "a\nb")]
    [InlineData("a<div><br></div><div>b</div>", "a\n\nb")]
    [InlineData("hemangiopericytoma<div>single cell type</div><div><br></div><div>ddx: x</div>", "hemangiopericytoma\nsingle cell type\n\nddx: x")]
    [InlineData("a<br><div>b</div>", "a\nb")]
    [InlineData("<div>a<br></div><div>b</div>", "a\nb")]
    [InlineData("a<br><br>b", "a\n\nb")]
    [InlineData("<div>a</div> <div>b</div>", "a\n b")]
    [InlineData("a<span>b</span><b>c</b><i>d</i><u>e</u> f", "abcde f")]
    [InlineData("<span style=\"color:red\">a</span><span>b</span>", "ab")]
    public async Task Import_BlockElements_BreakTheLineTheWayAnkiShowsThem(string field, string expected)
    {
        var run = await AnkiImportKit.ImportAsync([new AnkiFixtureCard("Pathology", field, "back")]);

        Assert.Equal(expected, Assert.Single(run.Cards).Front);
    }
}
