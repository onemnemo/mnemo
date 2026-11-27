using System.Linq;
using System.Threading.Tasks;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

/// <summary>Cards hold no audio, so a sound reference must not be left on them as a file name.</summary>
[Collection(AnkiPackageFixture.TestCollection)]
public sealed class FlashcardAnkiAudioTagTests
{
    [Fact]
    public async Task Import_SoundReferences_AreRemovedFromTheCardText_AndCounted()
    {
        var run = await AnkiImportKit.ImportAsync(
        [
            new AnkiFixtureCard("Listening", "hola [sound:hola.mp3]<br>Say it", "adios [sound:adios.mp3][sound:slow.mp3]"),
            new AnkiFixtureCard("Listening", "[sound:only.mp3]", "plain"),
        ]);

        var cards = run.Cards.OrderBy(c => c.Back, System.StringComparer.Ordinal).ToArray();
        Assert.Equal(["adios", "plain"], cards.Select(c => c.Back).ToArray());
        Assert.Equal(["hola\nSay it", string.Empty], cards.Select(c => c.Front).ToArray());
        var warning = Assert.Single(run.Result.Warnings, w => w.Key == "AnkiAudioNotImportedMany");
        Assert.Equal(2, warning.Count);
    }
}
