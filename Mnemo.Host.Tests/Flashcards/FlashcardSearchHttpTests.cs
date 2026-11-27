using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;
using Mnemo.Host.Contracts;
using Xunit;

namespace Mnemo.Host.Tests.Flashcards;

/// <summary>
/// The global search route with the flashcards provider and empty stand-ins for the other groups.
/// What matters here is that a card actually comes back, grouped under the flashcards key, with
/// the deck it belongs to attached.
/// </summary>
public sealed class FlashcardSearchHttpTests
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    [Fact]
    public async Task ACardMatchingTheQueryComesBackUnderTheFlashcardsGroup()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var deckId = await CreateDeckAsync(h, "Chemistry");
        await CreateCardAsync(h, deckId, "atomic number of carbon", "6");

        var response = await h.Client.GetAsync("/api/search?q=atomic+number+of+carbon");
        response.EnsureSuccessStatusCode();

        var result = JsonSerializer.Deserialize<GlobalSearchResponseDto>(await response.Content.ReadAsStringAsync(), Json)!;
        var group = Assert.Single(result.Groups, g => g.GroupKey == "flashcards");
        var hit = Assert.Single(group.Items, item => item.Title == "atomic number of carbon");
        Assert.Equal(deckId, hit.DeckId);
    }

    [Fact]
    public async Task AnEmptyQueryReturnsTheEmptyResponseWithoutCallingAnyProvider()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();

        var response = await h.Client.GetAsync("/api/search?q=");
        response.EnsureSuccessStatusCode();

        var result = JsonSerializer.Deserialize<GlobalSearchResponseDto>(await response.Content.ReadAsStringAsync(), Json)!;
        Assert.Empty(result.Groups);
    }

    [Fact]
    public async Task AQueryMatchingNothingReturnsNoGroups()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var deckId = await CreateDeckAsync(h, "Chemistry");
        await CreateCardAsync(h, deckId, "atomic number of carbon", "6");

        var response = await h.Client.GetAsync("/api/search?q=nothing+matches+this");
        response.EnsureSuccessStatusCode();

        var result = JsonSerializer.Deserialize<GlobalSearchResponseDto>(await response.Content.ReadAsStringAsync(), Json)!;
        Assert.Empty(result.Groups);
    }

    [Fact]
    public async Task KindsNamingFlashcardsStillFindsTheCard()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var deckId = await CreateDeckAsync(h, "Chemistry");
        await CreateCardAsync(h, deckId, "atomic number of carbon", "6");

        var response = await h.Client.GetAsync("/api/search?q=carbon&kinds=flashcards&matchAll=true&fuzzy=false");
        response.EnsureSuccessStatusCode();

        var result = JsonSerializer.Deserialize<GlobalSearchResponseDto>(await response.Content.ReadAsStringAsync(), Json)!;
        Assert.Single(result.Groups, g => g.GroupKey == "flashcards");
    }

    [Fact]
    public async Task KindsLeavingOutFlashcardsSkipsTheCardProvider()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var deckId = await CreateDeckAsync(h, "Chemistry");
        await CreateCardAsync(h, deckId, "atomic number of carbon", "6");

        var response = await h.Client.GetAsync("/api/search?q=carbon&kinds=notes,mindmaps");
        response.EnsureSuccessStatusCode();

        var result = JsonSerializer.Deserialize<GlobalSearchResponseDto>(await response.Content.ReadAsStringAsync(), Json)!;
        Assert.Empty(result.Groups);
    }

    [Fact]
    public async Task TheWarmRouteStartsTheIndexAndAnswersAtOnce()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();

        var response = await h.Client.PostAsync("/api/search/warm", null);

        Assert.Equal(System.Net.HttpStatusCode.Accepted, response.StatusCode);
        Assert.Equal(1, h.NoteIndex.Warms);
    }

    [Fact]
    public async Task AnUnknownKindIsRefused()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();

        var response = await h.Client.GetAsync("/api/search?q=carbon&kinds=notes,bogus");

        Assert.Equal(System.Net.HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("unknown_search_kind", await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task AKnownKindWithoutAProviderStillSearchesTheOthers()
    {
        await using var h = new FlashcardHttpHarness(withMindmapSearch: false);
        await h.StartAsync();
        var deckId = await CreateDeckAsync(h, "Chemistry");
        await CreateCardAsync(h, deckId, "atomic number of carbon", "6");

        var response = await h.Client.GetAsync("/api/search?q=carbon&kinds=notes,flashcards,mindmaps");
        response.EnsureSuccessStatusCode();

        var result = JsonSerializer.Deserialize<GlobalSearchResponseDto>(await response.Content.ReadAsStringAsync(), Json)!;
        Assert.Single(result.Groups, g => g.GroupKey == "flashcards");
    }

    private static async Task<string> CreateDeckAsync(FlashcardHttpHarness h, string name)
    {
        var response = await h.Client.PostAsync("/api/decks", JsonContent(new { name, folderId = (string?)null, presetId = (string?)null }));
        response.EnsureSuccessStatusCode();
        return JsonSerializer.Deserialize<DeckSummaryDto>(await response.Content.ReadAsStringAsync(), Json)!.Id;
    }

    private static async Task CreateCardAsync(FlashcardHttpHarness h, string deckId, string front, string back)
    {
        var response = await h.Client.PostAsync($"/api/decks/{deckId}/cards", JsonContent(new { type = "classic", front, back }));
        response.EnsureSuccessStatusCode();
    }

    private static StringContent JsonContent(object value) =>
        new(JsonSerializer.Serialize(value, Json), System.Text.Encoding.UTF8, "application/json");
}
