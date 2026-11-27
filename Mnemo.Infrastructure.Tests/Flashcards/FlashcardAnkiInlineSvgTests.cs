using System.Linq;
using System.Text;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.ImportExport.Adapters.Anki;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

/// <summary>A drawing written into a field becomes an SVG image where the field sits.</summary>
[Collection(AnkiPackageFixture.TestCollection)]
public sealed class FlashcardAnkiInlineSvgTests
{
    private const string Map = "<svg class=\"map\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 10 10\"><path id=\"shape\" d=\"M0 0L5 5\"/><script>alert(1)</script></svg>";

    private static readonly AnkiFixtureNoteType Borough = new(
        Id: 1700000000030L,
        Name: "Borough",
        FieldNames: ["Name", "MapSVG", "ShapeSVG"],
        Templates:
        [
            new AnkiFixtureTemplate("Identify", "<h1>Which borough?</h1><div>{{MapSVG}}</div><div>{{ShapeSVG}}</div>", "{{FrontSide}}<hr id=answer>{{Name}}"),
        ]);

    [Fact]
    public async Task Import_InlineSvgsOnTheFront_AreAttachedAsCleanedSvgImages()
    {
        var run = await AnkiImportKit.ImportAsync(
            [new AnkiFixtureCard("London", "Barking", Map, NoteType: Borough, ExtraFields: [Map.Replace("class=\"map\"", string.Empty)])]);

        var card = Assert.Single(run.Cards);
        Assert.Equal(string.Empty, card.Front);
        Assert.Equal("Barking", card.Back);
        Assert.Equal(2, card.Attachments.Count(a => a.Side == FlashcardAttachment.FrontSide));
        Assert.DoesNotContain("<", card.Front);
        Assert.DoesNotContain("path", card.Front);
        foreach (var attachment in card.Attachments)
        {
            Assert.EndsWith(".svg", attachment.FilePath);
            var stored = Encoding.UTF8.GetString(await System.IO.File.ReadAllBytesAsync(attachment.FilePath));
            Assert.Contains("id=\"shape\"", stored);
            Assert.DoesNotContain("script", stored);
        }
    }

    [Fact]
    public async Task Import_InlineSvgWithoutANamespace_IsStillAnImage()
    {
        var run = await AnkiImportKit.ImportAsync(
            [new AnkiFixtureCard("London", "Barking", "<svg viewBox=\"0 0 4 4\"><g><svg><rect width=\"1\" height=\"1\"/></svg></g></svg> after", NoteType: Borough, ExtraFields: [""])]);

        var card = Assert.Single(run.Cards);
        Assert.Single(card.Attachments);
        Assert.Empty(run.Result.Warnings.Where(w => w.Key.StartsWith("AnkiMedia")));
    }

    [Fact]
    public async Task Import_InlineSvgThatIsNotWellFormed_IsReportedAndLeavesNoMarkup()
    {
        var run = await AnkiImportKit.ImportAsync(
            [new AnkiFixtureCard("London", "Barking", "<svg xmlns=\"http://www.w3.org/2000/svg\"><path d=x></svg> text", NoteType: Borough, ExtraFields: [""])]);

        var card = Assert.Single(run.Cards);
        Assert.Empty(card.Attachments);
        Assert.Contains(run.Result.Warnings, w => w.Key.StartsWith("AnkiMediaImportFailed"));
        Assert.DoesNotContain("<", card.Front);
    }

    [Theory]
    [InlineData("a<svg><g><svg/></g></svg>b<svg/>c", "abc", 2)]
    [InlineData("no drawing", "no drawing", 0)]
    [InlineData("Front <svg><path d=\"M0 0\"/>", "Front <svg><path d=\"M0 0\"/>", 0)]
    [InlineData("A<svg>x</svg>B<svg>y", "AB<svg>y", 1)]
    public void Take_FindsEachTopLevelDrawing(string html, string expected, int count)
    {
        var (rest, drawings) = AnkiInlineSvg.Take(html);

        Assert.Equal(expected, rest);
        Assert.Equal(count, drawings.Count);
        Assert.All(drawings, d => Assert.Contains("xmlns=", d));
    }
}
