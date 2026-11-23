using System.Net.Http;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Host.Contracts;
using Xunit;

namespace Mnemo.Host.Tests.Flashcards;

/// <summary>What the library's deck tiles read: each deck's first card and its own week ahead.</summary>
public sealed class DeckLibraryTileHttpTests
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private const string Masks =
        """{"v":1,"mode":"hideOne","masks":[{"id":"aa","shape":"rect","x":0.1,"y":0.1,"w":0.2,"h":0.2,"order":0}]}""";

    [Fact]
    public async Task The_deck_list_carries_each_decks_first_card()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var plain = await CreateDeckAsync(h, "Plain");
        var empty = await CreateDeckAsync(h, "Empty");
        await h.Client.PostAsync($"/api/decks/{plain}/cards", Body(new { type = "classic", front = "Capital of Mongolia", back = "Ulaanbaatar" }));

        var decks = await h.Client.GetFromJsonAsync<List<DeckSummaryDto>>("/api/decks", Json);

        var cover = decks!.Single(d => d.Id == plain).Cover!;
        Assert.Equal("classic", cover.Type);
        Assert.Equal("Capital of Mongolia", cover.Front);
        Assert.Null(decks!.Single(d => d.Id == empty).Cover);
    }

    [Fact]
    public async Task An_occlusion_deck_covers_with_its_text_front()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var deck = await CreateDeckAsync(h, "Cells");
        await h.Facts.SaveFactAsync(new FlashcardFactDraft(
            null,
            deck,
            FlashcardCardType.OcclusionId,
            new Dictionary<string, string>
            {
                [FlashcardCardType.OcclusionFrontFieldId] = "Label the cell",
                [FlashcardCardType.OcclusionMasksFieldId] = Masks,
            },
            new Dictionary<string, IReadOnlyList<FlashcardAttachment>>
            {
                [FlashcardCardType.OcclusionImageFieldId] =
                    [new FlashcardAttachment("img1", FlashcardAttachment.FrontSide, "C:/elsewhere/cell.png", "cell.png", 10)],
            },
            []));

        var decks = await h.Client.GetFromJsonAsync<List<DeckSummaryDto>>("/api/decks", Json);

        var cover = decks!.Single().Cover!;
        Assert.Equal("occlusion", cover.Type);
        Assert.Equal("Label the cell", cover.Front);
    }

    [Fact]
    public async Task A_single_deck_leaves_the_cover_off()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var deck = await CreateDeckAsync(h, "Plain");
        await h.Client.PostAsync($"/api/decks/{deck}/cards", Body(new { type = "classic", front = "Q", back = "A" }));

        var one = await h.Client.GetFromJsonAsync<DeckSummaryDto>($"/api/decks/{deck}", Json);

        Assert.Null(one!.Cover);
    }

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
