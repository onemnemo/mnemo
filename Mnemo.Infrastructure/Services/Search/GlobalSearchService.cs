using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Services.Search;

namespace Mnemo.Infrastructure.Services.Search;

public sealed class GlobalSearchService : IGlobalSearchService
{
    // A group's best items are all that can be shown, so a very large match set is cut here.
    private const int RankedWindow = 200;

    private readonly IReadOnlyList<ISearchProvider> _providers;

    public GlobalSearchService(IEnumerable<ISearchProvider> providers)
    {
        _providers = providers.ToList();
    }

    public async Task<GlobalSearchResponse> SearchAsync(SearchQuery query, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(query.Text) || query.Tokens.Count == 0)
        {
            return new GlobalSearchResponse { Groups = [] };
        }

        var searchTasks = _providers
            .Where(provider => query.Includes(provider.GroupKey))
            .Select(provider => Task.Run(async () => new
            {
                Provider = provider,
                Items = await provider.SearchAsync(query, cancellationToken).ConfigureAwait(false)
            }, cancellationToken))
            .ToArray();

        var providerResults = await Task.WhenAll(searchTasks).ConfigureAwait(false);
        var groups = new List<SearchResultGroup>(providerResults.Length);

        foreach (var result in providerResults)
        {
            var orderedItems = result.Items
                .OrderByDescending(item => item.Score)
                .ThenBy(item => item.Title, System.StringComparer.OrdinalIgnoreCase)
                .Take(RankedWindow)
                .ToList();

            var take = query.GetLimitForGroup(result.Provider.GroupKey);
            var visibleItems = orderedItems.Take(take).ToList();

            groups.Add(new SearchResultGroup
            {
                GroupKey = result.Provider.GroupKey,
                GroupDisplayName = result.Provider.GroupDisplayName,
                GroupOrder = result.Provider.GroupOrder,
                ResultType = orderedItems.FirstOrDefault()?.Type ?? SearchResultType.Unknown,
                Items = visibleItems,
                TotalMatched = result.Items.Count
            });
        }

        return new GlobalSearchResponse
        {
            Groups = groups
                .Where(group => group.TotalMatched > 0)
                .OrderBy(group => group.GroupOrder)
                .ThenBy(group => group.GroupDisplayName, System.StringComparer.OrdinalIgnoreCase)
                .ToList()
        };
    }
}
