using System;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Proofing;
using Mnemo.Infrastructure.Modules.Proofing;
using WeCantSpell.Hunspell;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Proofing;

public sealed class HunspellProofingEngineTests
{
    private static HunspellProofingEngine Engine() =>
        new(new ProofingDictionaryCatalog(), new SilentLogger());

    [Fact]
    public void BothBundledLanguagesAreOffered()
    {
        Assert.Equal(["en-US", "es-ES"], Engine().Languages.Order());
    }

    [Fact]
    public async Task EnglishFlagsAMisspellingAtTheRightOffset()
    {
        const string text = "The quick brown fox jumpd over it.";

        var issues = await Engine().CheckAsync("en-US", text, CancellationToken.None);

        var issue = Assert.Single(issues);
        Assert.Equal("jumpd", issue.Text);
        Assert.Equal(text.IndexOf("jumpd", System.StringComparison.Ordinal), issue.Start);
        Assert.Equal(issue.Start + "jumpd".Length, issue.End);
        Assert.Equal("spelling", issue.Kind);
        Assert.Equal("error", issue.Tone);
        Assert.Empty(issue.Fixes);
    }

    [Fact]
    public async Task EnglishAcceptsOrdinaryProse()
    {
        var issues = await Engine().CheckAsync("en-US", "The quick brown fox jumped over the lazy dog.", CancellationToken.None);

        Assert.Empty(issues);
    }

    [Fact]
    public async Task SpanishAcceptsAWordWithANonAsciiLetterInEitherUnicodeForm()
    {
        const string precomposed = "La ni\u00F1a peque\u00F1a compr\u00F3 pan.";
        const string decomposed = "La nin\u0303a peque\u00F1a compr\u00F3 pan.";

        Assert.Empty(await Engine().CheckAsync("es-ES", precomposed, CancellationToken.None));
        Assert.Empty(await Engine().CheckAsync("es-ES", decomposed, CancellationToken.None));
    }

    [Fact]
    public async Task OffsetsSurviveNormalisingTheLookup()
    {
        const string text = "La nin\u0303a casaa.";

        var issue = Assert.Single(await Engine().CheckAsync("es-ES", text, CancellationToken.None));

        Assert.Equal("casaa", issue.Text);
        Assert.Equal(text.IndexOf("casaa", System.StringComparison.Ordinal), issue.Start);
    }

    [Fact]
    public async Task SuggestionsAreFoundForADecomposedWord()
    {
        const string decomposed = "nin\u0303o";
        var issue = new ProofingIssue(0, decomposed.Length, decomposed, "spelling", "error", null, null, null, []);

        var fixes = await Engine().SuggestAsync("es-ES", issue, decomposed, CancellationToken.None);

        Assert.NotEmpty(fixes);
    }

    [Fact]
    public async Task SpanishFlagsAMisspelling()
    {
        var issues = await Engine().CheckAsync("es-ES", "La casaa es grande.", CancellationToken.None);

        Assert.Equal("casaa", Assert.Single(issues).Text);
    }

    [Fact]
    public async Task ALanguageWithNoDictionaryReportsNothing()
    {
        Assert.Empty(await Engine().CheckAsync("de-DE", "Straaaasse", CancellationToken.None));
        Assert.Empty(await Engine().CheckAsync("ja-JP", "text here", CancellationToken.None));
    }

    [Fact]
    public async Task SuggestionsAreOfferedAndCapped()
    {
        var engine = Engine();
        var issue = new ProofingIssue(0, 5, "jumpd", "spelling", "error", null, null, null, []);

        var fixes = await engine.SuggestAsync("en-US", issue, "jumpd", CancellationToken.None);

        Assert.NotEmpty(fixes);
        Assert.True(fixes.Count <= HunspellProofingEngine.MaxSuggestions);
        Assert.Contains(fixes, f => f.Replacement == "jumped");
    }

    [Fact]
    public async Task ALanguageIsNotReadyUntilItHasBeenAskedFor()
    {
        var engine = Engine();

        Assert.False(engine.IsReady("en-US"));

        await engine.CheckAsync("en-US", "hello", CancellationToken.None);

        Assert.True(engine.IsReady("en-US"));
        Assert.False(engine.IsReady("de-DE"));
    }

    [Fact]
    public async Task AReadThatFailsStaysFailedWithoutRepeatedReads()
    {
        var attempts = 0;
        var engine = new HunspellProofingEngine(new ProofingDictionaryCatalog(), new SilentLogger(), (_, _) =>
        {
            attempts++;
            throw new IOException("The dictionary is corrupt.");
        });

        Assert.False(engine.HasFailed("en-US"));

        Assert.Empty(await engine.CheckAsync("en-US", "jumpd", CancellationToken.None));
        Assert.True(engine.HasFailed("en-US"));
        Assert.False(engine.IsReady("en-US"));

        Assert.Empty(await engine.CheckAsync("en-US", "jumpd", CancellationToken.None));
        Assert.False(engine.IsReady("en-US"));
        Assert.True(engine.HasFailed("en-US"));
        Assert.Equal(1, attempts);
    }

    [Fact]
    public async Task ARangeThatSplitsASurrogatePairIsSuggestedForRatherThanThrowing()
    {
        var engine = Engine();
        const string text = "\U0001F600speling";

        foreach (var (start, end) in new[] { (1, 4), (1, 9), (0, 1) })
        {
            var issue = new ProofingIssue(start, end, text[start..end], "spelling", "error", null, null, null, []);

            var fixes = await engine.SuggestAsync("en-US", issue, text, CancellationToken.None);

            Assert.NotNull(fixes);
        }
    }

    [Fact]
    public async Task ALoneSurrogateInsideAWordIsSuggestedForRatherThanThrowing()
    {
        var engine = Engine();
        const string word = "spel\uD83Ding";
        var issue = new ProofingIssue(0, word.Length, word, "spelling", "error", null, null, null, []);

        var fixes = await engine.SuggestAsync("en-US", issue, word, CancellationToken.None);

        Assert.NotNull(fixes);
    }

    [Fact]
    public async Task AnAlignedRangeAfterAnEmojiStillSuggests()
    {
        const string text = "\U0001F600speling";
        var issue = new ProofingIssue(2, 9, text[2..9], "spelling", "error", null, null, null, []);

        var fixes = await Engine().SuggestAsync("en-US", issue, text, CancellationToken.None);

        Assert.NotEmpty(fixes);
    }

    [Fact]
    public async Task ALoneSurrogateInAParagraphIsCheckedRatherThanThrowing()
    {
        var issues = await Engine().CheckAsync("en-US", "before \uD83D jumpd after", CancellationToken.None);

        Assert.Equal("jumpd", Assert.Single(issues).Text);
    }
}
