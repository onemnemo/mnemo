using System.Linq;
using System.Threading.Tasks;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

/// <summary>Content a template draws, or a field scripts, cannot be rebuilt. The import says so.</summary>
[Collection(AnkiPackageFixture.TestCollection)]
public sealed class FlashcardAnkiDrawnContentTests
{
    private static AnkiFixtureNoteType Type(string name, string question) => new(
        Id: 1700000000040L + name.Length,
        Name: name,
        FieldNames: ["Name", "Code"],
        Templates: [new AnkiFixtureTemplate("Card", question, "{{FrontSide}}<hr id=answer>{{Code}}")]);

    [Theory]
    [InlineData("<div id=\"globe\"></div><script>draw('{{Name}}')</script>")]
    [InlineData("<svg viewBox=\"0 0 1 1\"><text>{{Name}}</text></svg>")]
    public async Task Import_TemplateThatBuildsADrawing_WarnsOncePerNoteTypeNamingItAndTheDeck(string question)
    {
        var type = Type("Country", question);
        var run = await AnkiImportKit.ImportAsync(
        [
            new AnkiFixtureCard("Geography", "France", "FR", NoteType: type),
            new AnkiFixtureCard("Geography", "Spain", "ES", NoteType: type),
        ]);

        var warning = Assert.Single(run.Result.Warnings, w => w.Key == "AnkiTemplateDrawsContent");
        Assert.Equal("Country", warning.Params["noteType"]);
        Assert.Equal("Geography", warning.Params["deckName"]);
    }

    [Fact]
    public async Task Import_TemplateWithAScriptThatHoldsNoField_RaisesNoDrawingWarning()
    {
        var run = await AnkiImportKit.ImportAsync(
            [new AnkiFixtureCard("Geography", "France", "FR", NoteType: Type("Helper", "{{Name}}<script>window.shuffle && shuffle()</script>"))]);

        Assert.DoesNotContain(run.Result.Warnings, w => w.Key == "AnkiTemplateDrawsContent");
    }

    [Fact]
    public async Task Import_CountriesStyleTemplate_WhoseScriptFillsEmptySvgsFromADataAttribute_Warns()
    {
        var question = """
            <article id="countries-card" class="country-card" data-iso="{{ISO}}">
              <header><span class="answer-value">{{Name}}</span></header>
              <div class="picture"><svg class="map" role="img"></svg><div class="locator"><svg class="map globe"></svg></div></div>
            </article>
            <script>
            (function () {
              var card = document.getElementById('countries-card');
              window.CountriesCards.mount(card);
            })();
            </script>
            """;
        var type = new AnkiFixtureNoteType(
            Id: 1700000000099L,
            Name: "Country",
            FieldNames: ["Name", "ISO", "Capital"],
            Templates: [new AnkiFixtureTemplate("Locate", question, question.Replace("data-iso", "data-side=\"back\" data-iso"))]);

        var run = await AnkiImportKit.ImportAsync([new AnkiFixtureCard("Countries", "France", "FR", NoteType: type, ExtraFields: ["Paris"])]);

        var warning = Assert.Single(run.Result.Warnings, w => w.Key == "AnkiTemplateDrawsContent");
        Assert.Equal("Country", warning.Params["noteType"]);
    }

    [Fact]
    public async Task Import_TemplateWithAnEmptySvgAndNoScript_AlsoWarns()
    {
        var run = await AnkiImportKit.ImportAsync(
            [new AnkiFixtureCard("Geography", "France", "FR", NoteType: Type("Blank", "{{Name}}<svg class=\"map\"></svg>"))]);

        Assert.Contains(run.Result.Warnings, w => w.Key == "AnkiTemplateDrawsContent");
    }

    [Fact]
    public async Task Import_PlainTemplate_RaisesNoDrawingWarning()
    {
        var run = await AnkiImportKit.ImportAsync(
            [new AnkiFixtureCard("Geography", "France", "FR", NoteType: Type("Plain", "{{Name}}"))]);

        Assert.DoesNotContain(run.Result.Warnings, w => w.Key == "AnkiTemplateDrawsContent");
    }

    [Fact]
    public async Task Import_ScriptAndStyleBlocksInFields_AreLeftOutAndCounted()
    {
        var run = await AnkiImportKit.ImportAsync(
        [
            new AnkiFixtureCard("Geography", "France<style>.a { color: red }</style><script>alert(1)</script>", "FR"),
            new AnkiFixtureCard("Geography", "Spain", "<svg xmlns=\"http://www.w3.org/2000/svg\"><style>.a { fill: red }</style><rect/></svg>ES"),
        ]);

        Assert.Equal(["ES", "FR"], run.Cards.Select(c => c.Back).Order().ToArray());
        Assert.Contains(run.Cards, c => c.Front == "France");
        var warning = Assert.Single(run.Result.Warnings, w => w.Key == "AnkiFieldBlocksDroppedMany");
        Assert.Equal(2, warning.Count);
    }
}
