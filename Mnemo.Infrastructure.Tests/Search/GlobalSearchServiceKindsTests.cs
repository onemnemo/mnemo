using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Services.Search;
using Mnemo.Infrastructure.Services.Search;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Search;

public sealed class GlobalSearchServiceKindsTests
{
    [Fact]
    public async Task NoKindsRunsEveryProvider()
    {
        var notes = new RecordingProvider("notes");
        var cards = new RecordingProvider("flashcards");

        var response = await new GlobalSearchService([notes, cards]).SearchAsync(SearchQuery.Create("rock"), CancellationToken.None);

        Assert.Equal(1, notes.Calls);
        Assert.Equal(1, cards.Calls);
        Assert.Equal(["notes", "flashcards"], response.Groups.Select(g => g.GroupKey).OrderByDescending(k => k));
    }

    [Fact]
    public async Task KindsRunOnlyTheNamedProviders()
    {
        var notes = new RecordingProvider("notes");
        var cards = new RecordingProvider("flashcards");
        var maps = new RecordingProvider("mindmaps");

        var query = SearchQuery.Create("rock", kinds: ["flashcards", "MINDMAPS"]);
        var response = await new GlobalSearchService([notes, cards, maps]).SearchAsync(query, CancellationToken.None);

        Assert.Equal(0, notes.Calls);
        Assert.Equal(1, cards.Calls);
        Assert.Equal(1, maps.Calls);
        Assert.DoesNotContain(response.Groups, g => g.GroupKey == "notes");
    }

    [Fact]
    public async Task AnEmptyKindListRunsNothing()
    {
        var notes = new RecordingProvider("notes");

        var response = await new GlobalSearchService([notes]).SearchAsync(SearchQuery.Create("rock", kinds: []), CancellationToken.None);

        Assert.Equal(0, notes.Calls);
        Assert.Empty(response.Groups);
    }

    [Fact]
    public async Task TheCancellationTokenReachesEveryProvider()
    {
        var notes = new RecordingProvider("notes");
        var cards = new RecordingProvider("flashcards");
        using var cts = new CancellationTokenSource();

        await new GlobalSearchService([notes, cards]).SearchAsync(SearchQuery.Create("rock"), cts.Token);

        Assert.Equal(cts.Token, notes.Token);
        Assert.Equal(cts.Token, cards.Token);
    }

    [Fact]
    public void TheFlagsReachTheQuery()
    {
        var query = SearchQuery.Create("rock cycle", fuzzy: false, matchAllTokens: true);

        Assert.False(query.Fuzzy);
        Assert.True(query.MatchAllTokens);
        Assert.Equal(2, query.Tokens.Count);
    }

    private sealed class RecordingProvider(string key) : ISearchProvider
    {
        public int Calls { get; private set; }
        public CancellationToken Token { get; private set; }

        public string ProviderId => key;
        public string GroupKey => key;
        public string GroupDisplayName => key;
        public int GroupOrder => 1;

        public Task<IReadOnlyList<SearchResultItem>> SearchAsync(SearchQuery query, CancellationToken cancellationToken)
        {
            Calls++;
            Token = cancellationToken;
            IReadOnlyList<SearchResultItem> items =
            [
                new SearchResultItem { Id = key + "1", ProviderId = key, Title = "rock " + key, Score = 1 },
            ];
            return Task.FromResult(items);
        }
    }
}
