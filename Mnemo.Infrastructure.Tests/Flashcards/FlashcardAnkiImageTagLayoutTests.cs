using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

/// <summary>An image tag whose attributes sit on more than one line still attaches its picture.</summary>
[Collection(AnkiPackageFixture.TestCollection)]
public sealed class FlashcardAnkiImageTagLayoutTests
{
    [Theory]
    [InlineData("<img src=\"a.png\"\nstyle=\"width:50.0%\" />")]
    [InlineData("<img\nsrc=\"a.png\" style=\"width:50.0%\" />")]
    [InlineData("<img\r\n  src=\"a.png\"\r\n  style=\"width:50.0%\"\r\n/>")]
    public async Task Import_ImageTagBrokenAcrossLines_AttachesTheImage(string tag)
    {
        var run = await AnkiImportKit.ImportAsync(
            [new AnkiFixtureCard("Rust", $"Where is it stored?\n{tag}\nAfter", "Heap")],
            new Dictionary<string, byte[]> { ["a.png"] = AnkiImportKit.Png() });

        var card = Assert.Single(run.Cards);
        var attachment = Assert.Single(card.Attachments);
        Assert.Equal("a.png", attachment.DisplayName);
        Assert.Equal(FlashcardAttachment.FrontSide, attachment.Side);
        Assert.DoesNotContain("<", card.Front);
        Assert.DoesNotContain("style", card.Front);
        Assert.DoesNotContain(run.Result.Warnings, w => w.Key.StartsWith("AnkiMedia"));
    }

    [Fact]
    public async Task Import_SpanTagBrokenAcrossLines_LeavesNoMarkupInTheText()
    {
        var run = await AnkiImportKit.ImportAsync(
            [new AnkiFixtureCard("Rust", "<span\nstyle=\"color:red\">hello</span> world", "b")]);

        var card = Assert.Single(run.Cards);
        Assert.Equal("hello world", card.Front);
    }
}
