using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Services.Search;
using Mnemo.Infrastructure.Services.Mindmap.Persistence;

namespace Mnemo.Infrastructure.Services.Search;

/// <summary>Matches titles and node text through the FTS mirror so no map document is deserialized.</summary>
public sealed class MindmapSearchProvider : ISearchProvider
{
    // Generous because a common word can match a node on most maps of a large library.
    private const int MapHitLimit = 200;

    private const int PreviewLength = 120;

    private readonly IMindmapStore _store;

    public MindmapSearchProvider(IMindmapStore store)
    {
        _store = store;
    }

    public string ProviderId => "mindmaps";
    public string GroupKey => "mindmaps";
    public string GroupDisplayName => "Mindmaps";
    public int GroupOrder => 4;

    public async Task<IReadOnlyList<SearchResultItem>> SearchAsync(SearchQuery query, CancellationToken cancellationToken)
    {
        var maps = await _store.ListAsync(cancellationToken).ConfigureAwait(false);
        // With matchAll a word may sit in the title and another in nodes so each word is looked up alone.
        var words = query.MatchAllTokens ? query.Tokens : [query.Text];
        var wordHits = new List<Dictionary<string, List<string>>>(words.Count);
        foreach (var word in words)
        {
            var nodeHits = await _store.SearchAllAsync(word, MapHitLimit, cancellationToken).ConfigureAwait(false);
            wordHits.Add(nodeHits
                .GroupBy(hit => hit.MapId)
                .ToDictionary(group => group.Key, group => group.Select(hit => hit.Text).ToList()));
        }

        var results = new List<SearchResultItem>();
        foreach (var map in maps)
        {
            cancellationToken.ThrowIfCancellationRequested();

            var matched = new bool[words.Count];
            var hits = new List<string>();
            for (var i = 0; i < words.Count; i++)
            {
                if (wordHits[i].TryGetValue(map.Id, out var found))
                {
                    matched[i] = true;
                    hits.AddRange(found);
                }
                else if (query.MatchAllTokens)
                {
                    matched[i] = TextSearchMatch.MatchTokens(map.Title, [words[i]], true, query.Fuzzy);
                }
            }

            var titleMatches = TextSearchMatch.MatchTokens(map.Title, query.Tokens, query.MatchAllTokens, query.Fuzzy);
            var wanted = query.MatchAllTokens ? matched.All(m => m) : titleMatches || hits.Count > 0;
            if (!wanted)
            {
                continue;
            }

            var body = hits.Count == 0 ? null : string.Join('\n', hits);
            var score = SimpleSearchScorer.Compute(map.Title, null, body, query.Tokens, query.Fuzzy, matchAllTokens: false);

            results.Add(new SearchResultItem
            {
                Id = map.Id,
                Type = SearchResultType.Mindmap,
                ProviderId = ProviderId,
                Title = map.Title,
                Preview = Preview(hits.Count == 0 ? null : hits),
                GroupName = GroupDisplayName,
                Score = score,
                FolderId = map.FolderId,
                ModifiedAt = map.ModifiedAt,
                NavigationTarget = new SearchNavigationTarget
                {
                    Route = "mindmap",
                    Parameter = map.Id,
                    Href = "mindmap"
                },
                Href = "mindmap",
                Payload = map.Id
            });
        }

        return results;
    }

    private static string? Preview(IReadOnlyList<string>? hits)
    {
        var text = hits?.FirstOrDefault(hit => !string.IsNullOrWhiteSpace(hit))?.Trim();
        if (text is null)
        {
            return null;
        }

        return text.Length <= PreviewLength ? text : $"{text[..PreviewLength]}...";
    }
}
