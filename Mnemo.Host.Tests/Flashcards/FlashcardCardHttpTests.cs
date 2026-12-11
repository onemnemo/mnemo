using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Mnemo.Host.Contracts;
using Xunit;

namespace Mnemo.Host.Tests.Flashcards;

public sealed class FlashcardCardHttpTests
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    [Fact]
    public async Task TheViewRouteAnswersTheCardWithItsSchedule()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var deckId = await CreateDeckAsync(h, "Spanish");
        var created = await h.Client.PostAsync($"/api/decks/{deckId}/cards", JsonBody(new { type = "classic", front = "gato", back = "cat" }));
        var cardId = JsonSerializer.Deserialize<CardDto>(await created.Content.ReadAsStringAsync(), Json)!.Id;

        var response = await h.Client.GetAsync($"/api/flashcards/cards/{cardId}/view");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var view = JsonSerializer.Deserialize<CardViewDto>(await response.Content.ReadAsStringAsync(), Json)!;
        Assert.Equal(cardId, view.Card.Id);
        Assert.Equal(deckId, view.Card.DeckId);
        Assert.Equal("gato", view.Card.Front);
        Assert.Equal(0, view.Schedule.Reps);
        Assert.Equal("New", view.Schedule.FsrsState, ignoreCase: true);
    }

    [Fact]
    public async Task TheViewRouteMatchesTheDeckListRow()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var deckId = await CreateDeckAsync(h, "Spanish");
        await h.Client.PostAsync($"/api/decks/{deckId}/cards", JsonBody(new { type = "classic", front = "gato", back = "cat" }));
        var page = JsonSerializer.Deserialize<CardPageDto>(await h.Client.GetStringAsync($"/api/decks/{deckId}/cards"), Json)!;
        var row = Assert.Single(page.Items);

        var view = JsonSerializer.Deserialize<CardViewDto>(await h.Client.GetStringAsync($"/api/flashcards/cards/{row.Card.Id}/view"), Json)!;

        Assert.Equal(row.Card.Front, view.Card.Front);
        Assert.Equal(row.Card.Back, view.Card.Back);
        Assert.Equal(row.Schedule.DueDate, view.Schedule.DueDate);
        Assert.Equal(row.Schedule.FsrsState, view.Schedule.FsrsState);
    }

    [Fact]
    public async Task TheTagRoutesListEachTagOnceInOrder()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var spanish = await CreateDeckAsync(h, "Spanish");
        var french = await CreateDeckAsync(h, "French");
        await h.Client.PostAsync($"/api/decks/{spanish}/cards", JsonBody(new { type = "classic", front = "gato", back = "cat", tags = new[] { "noun", "animal" } }));
        await h.Client.PostAsync($"/api/decks/{spanish}/cards", JsonBody(new { type = "classic", front = "perro", back = "dog", tags = new[] { "animal" } }));
        await h.Client.PostAsync($"/api/decks/{spanish}/cards", JsonBody(new { type = "classic", front = "ir", back = "to go" }));
        await h.Client.PostAsync($"/api/decks/{french}/cards", JsonBody(new { type = "classic", front = "aller", back = "to go", tags = new[] { "verb" } }));

        Assert.Equal(["animal", "noun"], (await h.Client.GetFromJsonAsync<string[]>($"/api/decks/{spanish}/card-tags"))!);
        Assert.Equal(["animal", "noun", "verb"], (await h.Client.GetFromJsonAsync<string[]>("/api/card-tags"))!);
    }

    [Fact]
    public async Task TheViewRouteAnswers404ForAnUnknownCard()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();

        var response = await h.Client.GetAsync("/api/flashcards/cards/nope/view");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Contains("unknown_card", await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task CreatingADeckThenACardRoundTripsThroughTheRealRoutes()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();

        var deckId = await CreateDeckAsync(h, "Spanish");

        var response = await h.Client.PostAsync($"/api/decks/{deckId}/cards", JsonBody(new
        {
            type = "classic",
            front = "gato",
            back = "cat",
            tags = new[] { "animals" },
        }));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var card = Parse<CardDto>(await response.Content.ReadAsStringAsync());
        Assert.Equal("gato", card.Front);
        Assert.Equal("cat", card.Back);
        Assert.Equal(deckId, card.DeckId);
        Assert.Contains("animals", card.Tags);

        var page = await h.Client.GetFromJsonAsync<CardPageDto>($"/api/decks/{deckId}/cards", Json);
        Assert.Equal(1, page!.TotalCount);
        Assert.Equal(card.Id, page.Items[0].Card.Id);
    }

    [Fact]
    public async Task CreatingACardAgainstAMissingDeckIsA404NotAForeignKeyCrash()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();

        var response = await h.Client.PostAsync("/api/decks/does-not-exist/cards", JsonBody(new
        {
            type = "classic",
            front = "front",
            back = "back",
        }));

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        var error = Parse<ErrorDto>(await response.Content.ReadAsStringAsync());
        Assert.Equal("unknown_deck", error.Error);
    }

    [Fact]
    public async Task ACardWithNoFrontIsRefusedBeforeAnythingIsWritten()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var deckId = await CreateDeckAsync(h, "Empty front");

        var response = await h.Client.PostAsync($"/api/decks/{deckId}/cards", JsonBody(new
        {
            type = "classic",
            front = "   ",
            back = "back",
        }));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("invalid_front", Parse<ErrorDto>(await response.Content.ReadAsStringAsync()).Error);

        var page = await h.Client.GetFromJsonAsync<CardPageDto>($"/api/decks/{deckId}/cards", Json);
        Assert.Equal(0, page!.TotalCount);
    }

    [Fact]
    public async Task SuspendingACardThroughTheBatchRouteIsVisibleOnTheNextQuery()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var deckId = await CreateDeckAsync(h, "Batch ops");
        var card = await CreateCardAsync(h, deckId, "front", "back");

        var response = await h.Client.PostAsync("/api/cards/suspend", JsonBody(new
        {
            cardIds = new[] { card.Id },
            value = true,
        }));
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);

        var reloaded = await h.Client.GetFromJsonAsync<CardDto>($"/api/cards/{card.Id}", Json);
        Assert.Equal("suspended", reloaded!.State);
    }

    [Fact]
    public async Task TheSamePictureAttachedTwiceStaysTwoAttachments()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var deckId = await CreateDeckAsync(h, "Pictures");
        using var form = new MultipartFormDataContent();
        form.Add(new ByteArrayContent([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 5]), "file", "a.png");
        var upload = await h.Client.PostAsync("/api/flashcards/assets", form);
        var assetId = Parse<CardAssetDto>(await upload.Content.ReadAsStringAsync()).AssetId;
        var attachment = new { id = (string?)null, assetId, side = "front", displayName = "a.png", caption = (string?)null };

        var response = await h.Client.PostAsync($"/api/decks/{deckId}/cards", JsonBody(new
        {
            type = "classic",
            front = "Q",
            back = "A",
            attachments = new[] { attachment, attachment },
        }));

        var card = Parse<CardDto>(await response.Content.ReadAsStringAsync());
        Assert.Equal(2, card.Attachments.Count);
        Assert.NotEqual(card.Attachments[0].Id, card.Attachments[1].Id);
        Assert.All(card.Attachments, a => Assert.Equal(assetId, a.AssetId));
    }

    private static async Task<string> CreateDeckAsync(FlashcardHttpHarness h, string name)
    {
        var response = await h.Client.PostAsync("/api/decks", JsonBody(new { name, folderId = (string?)null, presetId = (string?)null }));
        response.EnsureSuccessStatusCode();
        return Parse<DeckSummaryDto>(await response.Content.ReadAsStringAsync()).Id;
    }

    private static async Task<CardDto> CreateCardAsync(FlashcardHttpHarness h, string deckId, string front, string back)
    {
        var response = await h.Client.PostAsync($"/api/decks/{deckId}/cards", JsonBody(new { type = "classic", front, back }));
        response.EnsureSuccessStatusCode();
        return Parse<CardDto>(await response.Content.ReadAsStringAsync());
    }

    private static StringContent JsonBody(object value) =>
        new(JsonSerializer.Serialize(value, Json), Encoding.UTF8, "application/json");

    private static T Parse<T>(string body) => JsonSerializer.Deserialize<T>(body, Json)!;
}
