using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

/// <summary>A deletion typed in a rich editor can run over several blocks and wrap a picture.</summary>
[Collection(AnkiPackageFixture.TestCollection)]
public sealed class FlashcardAnkiClozeLayoutTests
{
    private static readonly AnkiFixtureNoteType ClozeNoteType = new(
        Id: 1700000000001L,
        Name: "Cloze",
        FieldNames: ["Text", "Extra"],
        Templates: [new AnkiFixtureTemplate("Cloze", "{{cloze:Text}}", "{{cloze:Text}}<br>{{Extra}}")],
        IsCloze: true);

    private static AnkiFixtureCard Note(string text) => new("Obstetrics", text, string.Empty, NoteType: ClozeNoteType);

    [Fact]
    public async Task Import_DeletionAcrossBlocks_IsOneDeletion()
    {
        var run = await AnkiImportKit.ImportAsync(
            [Note("What are the manoeuvres?<div><br /></div><div>{{c1::Feel for the butt,</div><div><br /></div><div>feel for the shoulder}}</div>")]);

        var card = Assert.Single(run.Cards);
        Assert.Equal(FlashcardType.Cloze, card.Type);
        Assert.DoesNotContain("{{", card.Front);
        Assert.Contains("[…]", card.Front);
        var fact = Assert.Single(run.Facts.Values);
        Assert.Contains("{{c1::Feel for the butt,\nfeel for the shoulder}}", fact.Value(FlashcardCardType.ClozeTextFieldId));
        Assert.DoesNotContain(run.Result.Warnings, w => w.Key.StartsWith("AnkiCloze"));
    }

    [Fact]
    public async Task Import_ImageInsideADeletion_ShowsWithTheAnswerRatherThanTheQuestion()
    {
        var run = await AnkiImportKit.ImportAsync(
            [Note("Name the view<div><br /></div><div>{{c1::Feel for the butt</div><div><br /></div><div><img src=\"p.png\" />}}</div>")],
            new Dictionary<string, byte[]> { ["p.png"] = AnkiImportKit.Png() });

        var card = Assert.Single(run.Cards);
        Assert.Equal(FlashcardType.Cloze, card.Type);
        Assert.DoesNotContain("{{", card.Front);
        var attachment = Assert.Single(card.Attachments);
        Assert.Equal("p.png", attachment.DisplayName);
        Assert.Equal(FlashcardAttachment.BackSide, attachment.Side);
        var fact = Assert.Single(run.Facts.Values);
        Assert.Contains("{{c1::Feel for the butt}}", fact.Value(FlashcardCardType.ClozeTextFieldId));
    }

    [Fact]
    public async Task Import_UnclosedDeletionInAClozeNote_IsReportedAsAPlainCard()
    {
        var run = await AnkiImportKit.ImportAsync([Note("The {{c1::answer is never closed")]);

        var card = Assert.Single(run.Cards);
        Assert.Equal(FlashcardType.Classic, card.Type);
        var warning = Assert.Single(run.Result.Warnings, w => w.Key == "AnkiClozeNotReadMany");
        Assert.Equal(1, warning.Count);
    }

    [Fact]
    public async Task Import_DeletionThatHoldsOnlyAPicture_StaysADeletion()
    {
        var run = await AnkiImportKit.ImportAsync(
            [Note("Name this: {{c1::<img src=\"p.png\" />}}")],
            new Dictionary<string, byte[]> { ["p.png"] = AnkiImportKit.Png() });

        var card = Assert.Single(run.Cards);
        Assert.Equal(FlashcardType.Cloze, card.Type);
        Assert.DoesNotContain("{{", card.Front);
        Assert.Contains("[…]", card.Front);
        Assert.Equal(FlashcardAttachment.BackSide, Assert.Single(card.Attachments).Side);
        Assert.Contains("{{c1::[image]}}", Assert.Single(run.Facts.Values).Value(FlashcardCardType.ClozeTextFieldId));
        Assert.DoesNotContain(run.Result.Warnings, w => w.Key.StartsWith("AnkiCloze"));
    }

    [Fact]
    public async Task Import_PictureInOneDeletion_IsOnTheBackOfEverySiblingCard()
    {
        var run = await AnkiImportKit.ImportAsync(
            [Note("{{c1::<img src=\"p.png\" />}} borders {{c2::France}}")],
            new Dictionary<string, byte[]> { ["p.png"] = AnkiImportKit.Png() });

        Assert.Equal(2, run.Cards.Count);
        Assert.All(run.Cards, card => Assert.Equal(FlashcardAttachment.BackSide, Assert.Single(card.Attachments).Side));
    }
}
