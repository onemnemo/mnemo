using Mnemo.Infrastructure.Services.Search;

namespace Mnemo.Infrastructure.Tests;

public class TextSearchMatchTests
{
    [Fact]
    public void MatchTokens_MultiKeyword_Or_MatchesAny()
    {
        var tokens = TextSearchMatch.ResolveSearchTokens("Lenin, Germany, Russia");
        Assert.True(TextSearchMatch.MatchTokens("Russia and France", tokens, matchAll: false, fuzzy: false));
        Assert.False(TextSearchMatch.MatchTokens("France only", tokens, matchAll: false, fuzzy: false));
    }

    [Fact]
    public void MatchTokens_MultiKeyword_And_RequiresAll()
    {
        var tokens = TextSearchMatch.ResolveSearchTokens("Lenin Russia");
        Assert.True(TextSearchMatch.MatchTokens("Lenin wrote about Russia", tokens, matchAll: true, fuzzy: false));
        Assert.False(TextSearchMatch.MatchTokens("Lenin only", tokens, matchAll: true, fuzzy: false));
    }

    [Fact]
    public void MatchTokens_Fuzzy_Typo()
    {
        var tokens = TextSearchMatch.ResolveSearchTokens("Germany");
        Assert.True(TextSearchMatch.MatchTokens("Trip to Gemany in 1920", tokens, matchAll: true, fuzzy: true));
        Assert.False(TextSearchMatch.MatchTokens("Trip to Gemany in 1920", tokens, matchAll: true, fuzzy: false));
    }

    [Fact]
    public void TryFindFirstMatch_FindsTypoWord()
    {
        var tokens = TextSearchMatch.ResolveSearchTokens("Germany");
        var text = "We visited Gemany last year.";
        Assert.True(TextSearchMatch.TryFindFirstMatch(text, tokens, fuzzy: true, out var start, out var len));
        Assert.Equal("Gemany", text.AsSpan(start, len).ToString());
    }

    [Theory]
    [InlineData("Rocks", "granite basalt", "granite basalt", true, false)]
    [InlineData("Rocks", "granite", "granite basalt", true, false)]
    [InlineData("Rocks", "granite", "granite basalt", false, false)]
    [InlineData("Granite notes", "basalt", "granite basalt", true, false)]
    [InlineData("Rocks", "a granyte here", "granite", false, true)]
    [InlineData("Rocks", "a granyte here", "granite", false, false)]
    [InlineData("", "", "granite", false, true)]
    public void MatchTokens_TitleAndBody_AgreesWithTheJoinedString(string title, string body, string query, bool matchAll, bool fuzzy)
    {
        var tokens = TextSearchMatch.ResolveSearchTokens(query);

        Assert.Equal(
            TextSearchMatch.MatchTokens(title + "\n" + body, tokens, matchAll, fuzzy),
            TextSearchMatch.MatchTokens(title, body, tokens, matchAll, fuzzy));
    }

    [Fact]
    public void TryFindFirstMatch_PrefersTheEarliestExactHit()
    {
        var tokens = TextSearchMatch.ResolveSearchTokens("basalt granite");

        Assert.True(TextSearchMatch.TryFindFirstMatch("a granite then basalt", tokens, fuzzy: false, out var index, out var length));
        Assert.Equal(2, index);
        Assert.Equal(7, length);
    }

    [Fact]
    public void TryFindFirstMatch_FindsATypoOnlyWhenFuzzy()
    {
        var tokens = TextSearchMatch.ResolveSearchTokens("granite");

        Assert.False(TextSearchMatch.TryFindFirstMatch("a granyte here", tokens, fuzzy: false, out _, out _));
        Assert.True(TextSearchMatch.TryFindFirstMatch("a granyte here", tokens, fuzzy: true, out var index, out var length));
        Assert.Equal(2, index);
        Assert.Equal(7, length);
    }

    [Fact]
    public void MatchTokens_Fuzzy_SplitsWordsOnPunctuation()
    {
        var tokens = TextSearchMatch.ResolveSearchTokens("Germany");

        Assert.True(TextSearchMatch.MatchTokens("(Gemany)/France", tokens, matchAll: true, fuzzy: true));
        Assert.True(TextSearchMatch.MatchTokens("trip_to-GERMANY!", tokens, matchAll: true, fuzzy: true));
    }
}
