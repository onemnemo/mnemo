using System;
using System.Linq;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Tests.Flashcards.Persistence;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

/// <summary>
/// The ids of what a collection seeds for itself. Every device seeds the same rows, and a copy of
/// a collection only lines up with another if those rows have the ids they have always had.
/// </summary>
public sealed class FlashcardSeedIdentityTests
{
    private static readonly DateTimeOffset Now = new(2026, 3, 5, 9, 30, 0, TimeSpan.Zero);

    [Fact]
    public void The_standard_preset_keeps_its_id()
    {
        Assert.Equal("preset-standard", FlashcardPreset.StandardPresetId);
        Assert.Equal("preset-standard", FlashcardPreset.CreateStandard(Now).Id);
    }

    [Fact]
    public void The_built_in_card_types_keep_their_ids_and_the_field_and_layout_ids_inside_them()
    {
        var types = FlashcardCardType.CreateBuiltIns(Now);

        Assert.Equal(
            new[] { "basic", "basic-reverse", "vocabulary", "cloze", "occlusion" },
            types.Select(t => t.Id).ToArray());

        Assert.Equal(new[] { "front", "back" }, Fields(types, "basic"));
        Assert.Equal(new[] { "recognition" }, Layouts(types, "basic"));
        Assert.Equal(new[] { "front", "back" }, Fields(types, "basic-reverse"));
        Assert.Equal(new[] { "recognition", "recall" }, Layouts(types, "basic-reverse"));
        Assert.Equal(new[] { "word", "meaning", "example" }, Fields(types, "vocabulary"));
        Assert.Equal(new[] { "recognition", "production", "in-context" }, Layouts(types, "vocabulary"));
        Assert.Equal(new[] { "text", "extra" }, Fields(types, "cloze"));
        Assert.Empty(Layouts(types, "cloze"));
        Assert.Equal(new[] { "image", "front", "back", "masks" }, Fields(types, "occlusion"));
        Assert.Empty(Layouts(types, "occlusion"));
    }

    [Fact]
    public async Task A_new_collection_seeds_the_built_in_types_under_those_ids_and_no_deck()
    {
        await using var h = new FlashcardStoreHarness(Now);
        await h.Store.InitializeAsync();

        var types = await h.Store.ReadAsync((conn, ct) => h.CardTypes.ListAsync(conn, ct));
        Assert.Equal(
            new[] { "basic", "basic-reverse", "cloze", "occlusion", "vocabulary" },
            types.Where(t => t.IsBuiltIn).Select(t => t.Id).Order(StringComparer.Ordinal).ToArray());

        var preset = await new FlashcardPresetService(h.Store, h.Presets, h.Decks, h.Clock).GetOrCreateStandardAsync();
        Assert.Equal("preset-standard", preset.Id);
        Assert.Empty(await h.Store.ReadAsync((conn, ct) => h.Decks.ListHeadersAsync(conn, ct)));
    }

    private static string[] Fields(System.Collections.Generic.IReadOnlyList<FlashcardCardType> types, string id) =>
        types.Single(t => t.Id == id).Fields.Select(f => f.Id).ToArray();

    private static string[] Layouts(System.Collections.Generic.IReadOnlyList<FlashcardCardType> types, string id) =>
        types.Single(t => t.Id == id).Layouts.Select(l => l.Id).ToArray();
}
