using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Mnemo.Host.Contracts;
using Xunit;

namespace Mnemo.Host.Tests.Flashcards;

public sealed class FlashcardFactHttpTests
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    [Fact]
    public async Task SavingMaterialAgainstALayoutTypeMaterializesACard()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var deckId = await CreateDeckAsync(h, "Facts");
        var typeId = await CreateCardTypeAsync(h);

        var response = await h.Client.PostAsync("/api/facts", JsonBody(new
        {
            deckId,
            typeId,
            values = new Dictionary<string, string> { ["front"] = "capital of France", ["back"] = "Paris" },
        }));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var saved = Parse<FactSavedDto>(await response.Content.ReadAsStringAsync());
        Assert.Equal(1, saved.Added);
        Assert.Single(saved.Cards);
        Assert.Equal("capital of France", saved.Cards[0].Front);
        Assert.Equal("Paris", saved.Cards[0].Back);

        var page = await h.Client.GetFromJsonAsync<CardPageDto>($"/api/decks/{deckId}/cards", Json);
        Assert.Equal(1, page!.TotalCount);
    }

    [Fact]
    public async Task MaterialWithNoDeckIsRefusedBeforeTouchingTheStore()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var typeId = await CreateCardTypeAsync(h);

        var response = await h.Client.PostAsync("/api/facts", JsonBody(new
        {
            deckId = "",
            typeId,
            values = new Dictionary<string, string> { ["front"] = "x", ["back"] = "y" },
        }));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("invalid_deck", Parse<ErrorDto>(await response.Content.ReadAsStringAsync()).Error);
    }

    [Fact]
    public async Task MaterialAgainstAMissingDeckIsA404()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var typeId = await CreateCardTypeAsync(h);

        var response = await h.Client.PostAsync("/api/facts", JsonBody(new
        {
            deckId = "no-such-deck",
            typeId,
            values = new Dictionary<string, string> { ["front"] = "x", ["back"] = "y" },
        }));

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("unknown_deck", Parse<ErrorDto>(await response.Content.ReadAsStringAsync()).Error);
    }

    [Fact]
    public async Task SavingMaterialSucceedsAfterTheDeckItNamesIsGone()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var home = await CreateDeckAsync(h, "Home");
        var elsewhere = await CreateDeckAsync(h, "Elsewhere");
        var typeId = await CreateCardTypeAsync(h);

        var created = await h.Client.PostAsync("/api/facts", JsonBody(new
        {
            deckId = home,
            typeId,
            values = new Dictionary<string, string> { ["front"] = "Q", ["back"] = "A" },
        }));
        created.EnsureSuccessStatusCode();
        var saved = Parse<FactSavedDto>(await created.Content.ReadAsStringAsync());

        var moved = await h.Client.PostAsync("/api/cards/move", JsonBody(new
        {
            cardIds = new[] { saved.Cards[0].Id },
            targetDeckId = elsewhere,
        }));
        moved.EnsureSuccessStatusCode();

        Assert.True(await h.Library.DeleteDeckAsync(home));

        var response = await h.Client.PutAsync($"/api/facts/{saved.Fact.Id}", JsonBody(new
        {
            id = saved.Fact.Id,
            deckId = home,
            typeId,
            values = new Dictionary<string, string> { ["front"] = "Q edited", ["back"] = "A" },
        }));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var again = Parse<FactSavedDto>(await response.Content.ReadAsStringAsync());
        Assert.Equal(elsewhere, again.Fact.DeckId);
        Assert.Equal("Q edited", Assert.Single(again.Cards).Front);
        Assert.Equal(elsewhere, again.Cards[0].DeckId);
    }

    [Fact]
    public async Task ACardTypeWithNoNameIsRefused()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();

        var response = await h.Client.PostAsync("/api/card-types", JsonBody(new
        {
            id = (string?)null,
            name = "  ",
            fields = Array.Empty<object>(),
            sortFieldId = (string?)null,
            layouts = Array.Empty<object>(),
        }));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("invalid_name", Parse<ErrorDto>(await response.Content.ReadAsStringAsync()).Error);
    }

    [Fact]
    public async Task DeletingAnUnknownCardTypeIsA404()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();

        var response = await h.Client.DeleteAsync("/api/card-types/does-not-exist");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task PreflightCountsTheCardsANewlyRequiredFieldWouldTake()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var deckId = await CreateDeckAsync(h, "Facts");
        var typeId = await CreateTwoCardTypeAsync(h);
        await SaveFactAsync(h, deckId, typeId, "with an answer", "Paris");
        await SaveFactAsync(h, deckId, typeId, "no answer yet", string.Empty);

        var response = await h.Client.PostAsync($"/api/card-types/{typeId}/preflight", JsonBody(new
        {
            id = typeId,
            name = "Basic",
            fields = new[]
            {
                new { id = "front", name = "Front", hint = (string?)null },
                new { id = "back", name = "Back", hint = (string?)null },
            },
            sortFieldId = "front",
            layouts = new[]
            {
                new { id = "card1", name = "Card 1", front = "{{front}}", back = "{{back}}", requires = (string?)null },
                new { id = "card2", name = "Card 2", front = "{{back}}", back = "{{front}}", requires = "back" },
            },
        }));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var preflight = Parse<CardTypePreflightDto>(await response.Content.ReadAsStringAsync());
        Assert.Equal(1, preflight.RemovedCardCount);
        Assert.Equal(1, preflight.AffectedFactCount);
    }

    [Fact]
    public async Task PreflightOnAnUnknownCardTypeIsA404()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();

        var response = await h.Client.PostAsync("/api/card-types/does-not-exist/preflight", JsonBody(new
        {
            id = "does-not-exist",
            name = "Basic",
            fields = Array.Empty<object>(),
            sortFieldId = (string?)null,
            layouts = Array.Empty<object>(),
        }));

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("unknown_card_type", Parse<ErrorDto>(await response.Content.ReadAsStringAsync()).Error);
    }

    [Fact]
    public async Task MaterialShowsTheOtherVersionOfAFieldAndForgetsItOnceSettled()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var deckId = await CreateDeckAsync(h, "Facts");
        var typeId = await CreateCardTypeAsync(h);
        var response = await h.Client.PostAsync("/api/facts", JsonBody(new
        {
            deckId,
            typeId,
            values = new Dictionary<string, string> { ["front"] = "capital of Norway", ["back"] = "Oslo" },
        }));
        var saved = Parse<FactSavedDto>(await response.Content.ReadAsStringAsync());
        var factId = saved.Fact.Id;
        await h.Store.WriteAsync(async (conn, tx, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = "UPDATE FlashcardFacts SET ExtraJson = $extra WHERE Id = $id;";
            cmd.Parameters.AddWithValue("$id", factId);
            cmd.Parameters.AddWithValue("$extra", """{"syncConflicts":{"back":"Oslo, the capital"}}""");
            await cmd.ExecuteNonQueryAsync(ct);
        });

        var fact = await h.Client.GetFromJsonAsync<FactDto>($"/api/facts/{factId}", Json);
        Assert.Equal("Oslo, the capital", fact!.SyncConflicts!["back"]);
        var byCard = await h.Client.GetFromJsonAsync<FactDto>($"/api/cards/{saved.Cards[0].Id}/fact", Json);
        Assert.Equal("Oslo, the capital", byCard!.SyncConflicts!["back"]);

        Assert.Equal(HttpStatusCode.NoContent, (await h.Client.DeleteAsync($"/api/facts/{factId}/sync-conflicts/back")).StatusCode);
        var again = await h.Client.DeleteAsync($"/api/facts/{factId}/sync-conflicts/back");
        Assert.Equal(HttpStatusCode.NotFound, again.StatusCode);
        Assert.Equal("unknown_sync_conflict", Parse<ErrorDto>(await again.Content.ReadAsStringAsync()).Error);
        Assert.Null((await h.Client.GetFromJsonAsync<FactDto>($"/api/facts/{factId}", Json))!.SyncConflicts);
    }

    private static async Task<string> CreateDeckAsync(FlashcardHttpHarness h, string name)
    {
        var response = await h.Client.PostAsync("/api/decks", JsonBody(new { name, folderId = (string?)null, presetId = (string?)null }));
        response.EnsureSuccessStatusCode();
        return Parse<DeckSummaryDto>(await response.Content.ReadAsStringAsync()).Id;
    }

    private static async Task<string> CreateCardTypeAsync(FlashcardHttpHarness h)
    {
        var response = await h.Client.PostAsync("/api/card-types", JsonBody(new
        {
            id = (string?)null,
            name = "Basic",
            fields = new[]
            {
                new { id = "front", name = "Front", hint = (string?)null },
                new { id = "back", name = "Back", hint = (string?)null },
            },
            sortFieldId = "front",
            layouts = new[]
            {
                new { id = "card1", name = "Card 1", front = "{{front}}", back = "{{back}}", requires = (string?)null },
            },
        }));
        response.EnsureSuccessStatusCode();
        return Parse<CardTypeDto>(await response.Content.ReadAsStringAsync()).Id;
    }

    private static async Task<string> CreateTwoCardTypeAsync(FlashcardHttpHarness h)
    {
        var response = await h.Client.PostAsync("/api/card-types", JsonBody(new
        {
            id = (string?)null,
            name = "Basic",
            fields = new[]
            {
                new { id = "front", name = "Front", hint = (string?)null },
                new { id = "back", name = "Back", hint = (string?)null },
            },
            sortFieldId = "front",
            layouts = new[]
            {
                new { id = "card1", name = "Card 1", front = "{{front}}", back = "{{back}}", requires = (string?)null },
                new { id = "card2", name = "Card 2", front = "{{back}}", back = "{{front}}", requires = (string?)null },
            },
        }));
        response.EnsureSuccessStatusCode();
        return Parse<CardTypeDto>(await response.Content.ReadAsStringAsync()).Id;
    }

    private static async Task SaveFactAsync(
        FlashcardHttpHarness h, string deckId, string typeId, string front, string back)
    {
        var response = await h.Client.PostAsync("/api/facts", JsonBody(new
        {
            deckId,
            typeId,
            values = new Dictionary<string, string> { ["front"] = front, ["back"] = back },
        }));
        response.EnsureSuccessStatusCode();
    }

    private static StringContent JsonBody(object value) =>
        new(JsonSerializer.Serialize(value, Json), Encoding.UTF8, "application/json");

    private static T Parse<T>(string body) => JsonSerializer.Deserialize<T>(body, Json)!;
}
