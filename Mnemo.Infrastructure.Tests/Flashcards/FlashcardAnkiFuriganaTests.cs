using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using Mnemo.Infrastructure.Services.ImportExport.Adapters.Anki;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

/// <summary>
/// Readings written as <c>漢字[かんじ]</c> are only readings where the note type's template runs the
/// field through a furigana filter. They are imported as ruby text, which the card renderer draws.
/// </summary>
[Collection(AnkiPackageFixture.TestCollection)]
public sealed class FlashcardAnkiFuriganaTests
{
    private static AnkiFixtureNoteType Japanese(string question, string answer) => new(
        Id: 1700000000010L,
        Name: "Japanese",
        FieldNames: ["Expression", "Reading", "Meaning"],
        Templates: [new AnkiFixtureTemplate("Recognition", question, answer)]);

    private static async Task<(string Front, string Back)> ImportAsync(
        string question, string answer, string expression, string reading, string meaning = "")
    {
        var run = await AnkiImportKit.ImportAsync(
            [new AnkiFixtureCard("Japanese", expression, reading, NoteType: Japanese(question, answer), ExtraFields: [meaning])]);
        var card = Assert.Single(run.Cards);
        return (card.Front, card.Back);
    }

    [Fact]
    public async Task Import_FuriganaFilter_WritesRubyText()
    {
        var (front, back) = await ImportAsync(
            "{{furigana:Expression}}", "{{FrontSide}}<hr id=answer>{{Meaning}}", "頑固[がんこ]", "", "stubborn");

        Assert.Equal("[頑固](がんこ)", front);
        Assert.Equal("stubborn", back);
    }

    [Fact]
    public async Task Import_FuriganaFilter_TakesTheBaseFromTheLastSpace()
    {
        var (front, _) = await ImportAsync(
            "{{furigana:Expression}}", "{{FrontSide}}", "私[わたし]は 世[よ]の 中[なか]のどんなことをするよりも<b>大空[おおぞら]</b>に", "");

        Assert.Equal("[私](わたし)は[世](よ)の[中](なか)のどんなことをするよりも[大空](おおぞら)に", front);
    }

    [Fact]
    public async Task Import_FuriganaFilterWithADoubleColon_IsStillAFilter()
    {
        var (front, _) = await ImportAsync("{{furigana::Expression}}", "{{FrontSide}}", "頑固[がんこ]", "");

        Assert.Equal("[頑固](がんこ)", front);
    }

    [Fact]
    public async Task Import_KanaAndKanjiFilters_KeepOnlyTheirHalf()
    {
        var (front, back) = await ImportAsync(
            "{{kana:Expression}}", "{{FrontSide}}<hr id=answer>{{kanji:Reading}}", "頑固[がんこ]", "頑固[がんこ]");

        Assert.Equal("がんこ", front);
        Assert.Equal("頑固", back);
    }

    [Fact]
    public async Task Import_BracketsInAFieldWithoutAFilter_AreLeftAsText()
    {
        var (front, back) = await ImportAsync(
            "{{furigana:Expression}}", "{{FrontSide}}<hr id=answer>{{Reading}}", "頑固[がんこ]", "see [1] and [sound:a.mp3]");

        Assert.Equal("[頑固](がんこ)", front);
        Assert.Equal("see [1] and [sound:a.mp3]", back);
    }

    [Fact]
    public async Task Import_RubyElements_BecomeRubyText()
    {
        var (front, _) = await ImportAsync(
            "{{Expression}}", "{{FrontSide}}", "<ruby><rb>頑固</rb><rp>(</rp><rt>がんこ</rt><rp>)</rp></ruby>な<ruby>人<rt>ひと</rt></ruby>", "");

        Assert.Equal("[頑固](がんこ)な[人](ひと)", front);
    }

    [Theory]
    [InlineData("[頑固](がんこ)な人", "<ruby>頑固<rt>がんこ</rt></ruby>な人")]
    [InlineData("see [1](2) and arr[i](x)", "see [1](2) and arr[i](x)")]
    [InlineData("[漢字](かん(じ))", "[漢字](かん(じ))")]
    public void ToRubyElements_OnlyWritesPairsTheRendererReads(string text, string expected) =>
        Assert.Equal(expected, AnkiFurigana.ToRubyElements(text));

    [Fact]
    public void Ruby_WritesAPairTheRendererCannotReadAsParentheses()
    {
        Assert.Equal("[頑固](がんこ)", AnkiFurigana.Ruby("頑固", "がんこ"));
        Assert.Equal("abc(def)", AnkiFurigana.Ruby("abc", "def"));
        Assert.Equal("頑固", AnkiFurigana.Ruby("頑固", " "));
    }

    [Fact]
    public async Task Import_BracketTextInAFieldWithoutAFilter_IsNeverRuby()
    {
        var (front, _) = await ImportAsync("{{Expression}}", "{{FrontSide}}", "[Mädchen](girl) and [日本語](https://example.com/page)", "");

        Assert.Equal("[Mädchen](girl) and [日本語](https://example.com/page)", front);
    }

    public static IEnumerable<object[]> RubyPairs()
    {
        var path = Path.Combine(System.AppContext.BaseDirectory, "Flashcards", "Fixtures", "ruby-pairs.json");
        using var document = JsonDocument.Parse(File.ReadAllText(path));
        return document.RootElement.EnumerateArray()
            .Select(item => new object[] { item.GetProperty("text").GetString()!, item.GetProperty("ruby").GetBoolean() })
            .ToList();
    }

    [Theory]
    [MemberData(nameof(RubyPairs))]
    public void ToRubyElements_RewritesExactlyThePairsTheCardRendererReadsAsRuby(string text, bool ruby)
    {
        var exported = AnkiFurigana.ToRubyElements(text);

        if (ruby)
            Assert.Contains("<ruby>", exported);
        else
            Assert.Equal(text, exported);
    }
}
