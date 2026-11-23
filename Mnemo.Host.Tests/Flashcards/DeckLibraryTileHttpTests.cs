using System.Net.Http;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Mnemo.Host.Contracts;
using Xunit;

namespace Mnemo.Host.Tests.Flashcards;

/// <summary>What the library's deck tiles read: each deck's own week ahead.</summary>
public sealed class DeckLibraryTileHttpTests
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    [Fact]
    public async Task The_deck_forecast_answers_every_deck_in_one_request()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var first = await CreateDeckAsync(h, "First");
        var second = await CreateDeckAsync(h, "Second");

        var forecasts = await h.Client.GetFromJsonAsync<List<DeckForecastDto>>("/api/study/forecast/decks?days=5", Json);

        Assert.Equal(2, forecasts!.Count);
        Assert.Contains(forecasts, f => f.DeckId == first);
        Assert.Contains(forecasts, f => f.DeckId == second);
        Assert.All(forecasts, f => Assert.Equal(5, f.Days.Count));
        Assert.Matches(@"^\d{4}-\d{2}-\d{2}$", forecasts![0].Days[0].Day);
    }

    private static async Task<string> CreateDeckAsync(FlashcardHttpHarness h, string name)
    {
        var response = await h.Client.PostAsync("/api/decks", Body(new { name }));
        return JsonSerializer.Deserialize<DeckSummaryDto>(await response.Content.ReadAsStringAsync(), Json)!.Id;
    }

    private static StringContent Body(object value) =>
        new(JsonSerializer.Serialize(value, Json), Encoding.UTF8, "application/json");
}
