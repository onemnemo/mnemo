using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Services.Search;
using Mnemo.Host.Contracts;
using Mnemo.Infrastructure.Services.Search;

namespace Mnemo.Host.Flashcards;

/// <summary>
/// The command-palette global search, fanned out across every registered
/// <see cref="ISearchProvider"/> (notes, flashcards, mind maps) by
/// <see cref="IGlobalSearchService"/>. <c>kinds</c> narrows the providers by group key, so a caller can ask for
/// cards and maps apart from page text. One HTTP surface for a search architecture that already
/// exists; this maps it rather than building a second one.
/// </summary>
public static class SearchEndpoints
{
    private const int DefaultLimitPerGroup = 10;
    private const int MaxLimitPerGroup = 50;

    // A fixed list, so a module that failed to load leaves its group empty instead of failing the whole search.
    private static readonly HashSet<string> KnownKinds = new(StringComparer.OrdinalIgnoreCase) { "notes", "flashcards", "mindmaps" };

    public static void MapSearch(this IEndpointRouteBuilder endpoints)
    {
        // The palette calls this when it opens, so the first keystroke does not pay for the note text build.
        endpoints.MapPost("/api/search/warm", (INoteTextIndex index) =>
        {
            index.Warm();
            return Results.Accepted();
        });

        endpoints.MapGet("/api/search", async (
            string? q,
            int? limit,
            string? kinds,
            bool? matchAll,
            bool? fuzzy,
            IGlobalSearchService search,
            CancellationToken cancellationToken) =>
        {
            var text = q?.Trim() ?? string.Empty;
            if (text.Length == 0)
                return Results.Ok(GlobalSearchResponseDto.Empty);

            string[]? kindList = null;
            if (!string.IsNullOrWhiteSpace(kinds))
            {
                kindList = kinds.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
                var unknown = kindList.FirstOrDefault(kind => !KnownKinds.Contains(kind));
                if (unknown is not null)
                    return Results.BadRequest(new ErrorDto("unknown_search_kind", $"No search kind '{unknown}'."));
            }

            var query = SearchQuery.Create(
                text,
                Math.Clamp(limit ?? DefaultLimitPerGroup, 1, MaxLimitPerGroup),
                fuzzy: fuzzy ?? true,
                matchAllTokens: matchAll ?? false,
                kinds: kindList);
            var response = await search.SearchAsync(query, cancellationToken).ConfigureAwait(false);
            return Results.Ok(GlobalSearchResponseDto.FromModel(response));
        });
    }
}
