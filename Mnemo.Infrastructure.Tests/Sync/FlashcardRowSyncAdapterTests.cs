using System.Text.Json.Nodes;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;
using Mnemo.Infrastructure.Services.Sync.Merge;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Sync;

public sealed class FlashcardRowSyncAdapterTests
{
    private static readonly string Old = Hlc.Format(1000, 0, "a");
    private static readonly string New = Hlc.Format(2000, 0, "b");

    private static readonly string[] RowKinds =
    {
        FlashcardSyncKinds.Preset, FlashcardSyncKinds.CardType, FlashcardSyncKinds.Deck,
        FlashcardSyncKinds.Fact, FlashcardSyncKinds.Card, FlashcardSyncKinds.Schedule,
    };

    [Fact]
    public async Task Every_kind_reads_back_on_another_store_exactly_as_it_was_applied()
    {
        await using var a = new FlashcardSyncHarness();
        await using var b = new FlashcardSyncHarness();
        await a.SeedAsync();
        await a.ExecAsync("UPDATE FlashcardDecks SET FolderId = 'folder-1' WHERE Id = 'deck-1';");
        await a.ReviewAsync("card-1", "deck-1", FlashcardSyncHarness.Now);

        Assert.Equal(RowKinds, FlashcardSyncTables.All.Select(s => s.Kind));
        Assert.Equal(new[] { "TrashId", "SweptTrashId", "SweptMaskJson" }, FlashcardSyncTables.Cards.LocalOnly);
        foreach (var spec in FlashcardSyncTables.All)
        {
            var kind = spec.Kind;
            var remote = await b.ScanAsync(kind);
            foreach (var (id, body) in await a.ScanAsync(kind))
            {
                var node = (JsonObject)JsonNode.Parse(body)!;
                foreach (var local in spec.LocalOnly)
                    Assert.False(node.ContainsKey(System.Text.Json.JsonNamingPolicy.CamelCase.ConvertName(local)), $"{kind} {id} carries {local}");
                Assert.DoesNotContain(spec.LocalOnly, local => spec.Columns.Any(c => c.Name == local));

                var applied = await b[kind].ApplyAsync(id, body, remote.GetValueOrDefault(id), default);

                Assert.Equal(SyncApplyStatus.Applied, applied.Status);
                Assert.Equal(body, applied.StoredBody);
                Assert.Equal(body, await b.BodyAsync(kind, id));
            }
        }
        Assert.Equal(1, await b.CountAsync("SELECT COUNT(*) FROM FlashcardCards WHERE FactId = 'fact-1' AND TrashId IS NULL;"));
    }

    [Theory]
    [InlineData(FlashcardSyncKinds.Preset, "FlashcardPresets", "Id", "preset-standard")]
    [InlineData(FlashcardSyncKinds.CardType, "FlashcardCardTypes", "Id", "basic")]
    [InlineData(FlashcardSyncKinds.Deck, "FlashcardDecks", "Id", "deck-1")]
    [InlineData(FlashcardSyncKinds.Fact, "FlashcardFacts", "Id", "fact-1")]
    [InlineData(FlashcardSyncKinds.Card, "FlashcardCards", "Id", "card-1")]
    [InlineData(FlashcardSyncKinds.Schedule, "FlashcardScheduling", "CardId", "card-1")]
    public async Task Fields_a_newer_build_wrote_travel_intact(string kind, string table, string idColumn, string id)
    {
        const string extra = "{\"future\":{\"colour\":\"teal\",\"n\":3}}";
        await using var a = new FlashcardSyncHarness();
        await using var b = new FlashcardSyncHarness();
        await a.SeedAsync();
        await b.SeedAsync();
        await a.ExecAsync($"UPDATE {table} SET ExtraJson = $x WHERE {idColumn} = $id;", ("$x", extra), ("$id", id));

        var body = (await a.BodyAsync(kind, id))!;
        Assert.Equal("teal", (string?)JsonNode.Parse(body)!["extra"]!["future"]!["colour"]);

        var applied = await b[kind].ApplyAsync(id, body, await b.BodyAsync(kind, id), default);

        Assert.Equal(body, applied.StoredBody);
        var stored = (string)(await b.ScalarAsync($"SELECT ExtraJson FROM {table} WHERE {idColumn} = $id;", ("$id", id)))!;
        Assert.True(JsonNode.DeepEquals(JsonNode.Parse(extra), JsonNode.Parse(stored)));
    }

    [Theory]
    [InlineData(FlashcardSyncKinds.Deck, "UPDATE FlashcardDecks SET Name = 'Mine' WHERE Id = 'deck-1';", "deck-1", "name")]
    [InlineData(FlashcardSyncKinds.Card, "UPDATE FlashcardCards SET Front = 'Mine' WHERE Id = 'card-1';", "card-1", "front")]
    [InlineData(FlashcardSyncKinds.Fact, "UPDATE FlashcardFacts SET ValuesJson = 'Mine' WHERE Id = 'fact-1';", "fact-1", "valuesJson")]
    [InlineData(FlashcardSyncKinds.Schedule, "UPDATE FlashcardScheduling SET Reps = 9 WHERE CardId = 'card-1';", "card-1", "dueDate")]
    public async Task A_row_edited_since_the_scan_is_not_overwritten(string kind, string edit, string id, string property)
    {
        await using var h = new FlashcardSyncHarness();
        await h.SeedAsync();
        var scanned = (await h.BodyAsync(kind, id))!;
        await h.ExecAsync(edit);
        var edited = await h.BodyAsync(kind, id);

        var result = await h[kind].ApplyAsync(id, FlashcardSyncHarness.With(scanned, property, "Theirs"), scanned, default);

        Assert.Equal(SyncApplyStatus.Stale, result.Status);
        Assert.Equal(edited, await h.BodyAsync(kind, id));
    }

    [Fact]
    public async Task Rows_wait_for_parents_that_have_not_arrived()
    {
        await using var a = new FlashcardSyncHarness();
        await using var b = new FlashcardSyncHarness();
        await a.SeedAsync();
        var deck = (await a.BodyAsync(FlashcardSyncKinds.Deck, "deck-1"))!;
        var fact = (await a.BodyAsync(FlashcardSyncKinds.Fact, "fact-1"))!;
        var card = (await a.BodyAsync(FlashcardSyncKinds.Card, "card-1"))!;

        Assert.Equal(SyncApplyStatus.MissingDependency, (await b[FlashcardSyncKinds.Deck].ApplyAsync("deck-1", deck, null, default)).Status);
        Assert.Equal(SyncApplyStatus.MissingDependency, (await b[FlashcardSyncKinds.Fact].ApplyAsync("fact-1", fact, null, default)).Status);
        Assert.Equal(SyncApplyStatus.MissingDependency, (await b[FlashcardSyncKinds.Card].ApplyAsync("card-1", card, null, default)).Status);
        Assert.Equal(0, await b.CountAsync("SELECT COUNT(*) FROM FlashcardDecks;"));
        Assert.Equal(0, await b.CountAsync("SELECT COUNT(*) FROM FlashcardFacts;"));
        Assert.Equal(0, await b.CountAsync("SELECT COUNT(*) FROM FlashcardCards;"));
    }

    [Fact]
    public async Task A_card_whose_layout_slot_another_card_holds_waits()
    {
        await using var a = new FlashcardSyncHarness();
        await using var b = new FlashcardSyncHarness();
        await a.SeedAsync(cardId: "card-a");
        await b.SeedAsync(cardId: "card-b");

        var result = await b[FlashcardSyncKinds.Card].ApplyAsync("card-a", (await a.BodyAsync(FlashcardSyncKinds.Card, "card-a"))!, null, default);

        Assert.Equal(SyncApplyStatus.MissingDependency, result.Status);
    }

    [Fact]
    public async Task A_remote_deck_delete_goes_to_the_trash_and_takes_its_cards_with_it()
    {
        await using var h = new FlashcardSyncHarness();
        await h.SeedAsync();
        await h.SeedCardAsync("card-2", "deck-1", null, null);
        var deck = (await h.BodyAsync(FlashcardSyncKinds.Deck, "deck-1"))!;
        var cards = await h.ScanAsync(FlashcardSyncKinds.Card);
        var fact = (await h.BodyAsync(FlashcardSyncKinds.Fact, "fact-1"))!;

        var result = await h[FlashcardSyncKinds.Deck].ApplyAsync("deck-1", null, deck, default);

        Assert.Equal(SyncApplyStatus.Applied, result.Status);
        Assert.Null(result.StoredBody);
        var entry = Assert.Single(await h.Fc.HeldAsync());
        Assert.Equal("deck", entry.Kind);
        Assert.Equal(2, await h.CountAsync("SELECT COUNT(*) FROM FlashcardCards WHERE TrashId IS NOT NULL;"));

        var cardAdapter = h[FlashcardSyncKinds.Card];
        Assert.Empty(await cardAdapter.ScanAsync(default));
        foreach (var (id, body) in cards)
            Assert.False(cardAdapter.CountsAsDirectDelete(id, body));
        Assert.Empty(await h.ScanAsync(FlashcardSyncKinds.Fact));
        Assert.False(h[FlashcardSyncKinds.Fact].CountsAsDirectDelete("fact-1", fact));
        Assert.Empty(await h.ScanAsync(FlashcardSyncKinds.Schedule));
        Assert.False(h[FlashcardSyncKinds.Schedule].CountsAsDirectDelete("card-1", null));
    }

    [Fact]
    public async Task A_card_deleted_on_its_own_counts_as_a_direct_delete()
    {
        await using var h = new FlashcardSyncHarness();
        await h.SeedAsync();
        var card = (await h.BodyAsync(FlashcardSyncKinds.Card, "card-1"))!;
        await h.Fc.Trash.DeleteAsync(new[] { new TrashDeleteRequest("card", "card-1") });

        var adapter = h[FlashcardSyncKinds.Card];
        Assert.Empty(await adapter.ScanAsync(default));
        Assert.True(adapter.CountsAsDirectDelete("card-1", card));
    }

    [Fact]
    public async Task A_remote_edit_of_a_deck_held_by_its_own_entry_restores_it_with_its_cards()
    {
        await using var h = new FlashcardSyncHarness();
        await h.SeedAsync();
        var deck = (await h.BodyAsync(FlashcardSyncKinds.Deck, "deck-1"))!;
        await h.Fc.Trash.DeleteAsync(new[] { new TrashDeleteRequest("deck", "deck-1") });
        var renamed = FlashcardSyncHarness.With(deck, "name", "Renamed");

        var result = await h[FlashcardSyncKinds.Deck].ApplyAsync("deck-1", renamed, null, default);

        Assert.Equal(SyncApplyStatus.Applied, result.Status);
        Assert.Equal(renamed, result.StoredBody);
        Assert.Empty(await h.Fc.HeldAsync());
        Assert.Single(await h.ScanAsync(FlashcardSyncKinds.Card));
        Assert.Single(await h.ScanAsync(FlashcardSyncKinds.Fact));
    }

    [Fact]
    public async Task A_remote_edit_of_a_card_held_by_its_deck_s_entry_updates_it_and_leaves_it_held()
    {
        await using var h = new FlashcardSyncHarness();
        await h.SeedAsync();
        var card = (await h.BodyAsync(FlashcardSyncKinds.Card, "card-1"))!;
        await h.Fc.Trash.DeleteAsync(new[] { new TrashDeleteRequest("deck", "deck-1") });

        var result = await h[FlashcardSyncKinds.Card].ApplyAsync("card-1", FlashcardSyncHarness.With(card, "back", "Edited"), null, default);

        Assert.Equal(SyncApplyStatus.Applied, result.Status);
        Assert.Null(result.StoredBody);
        Assert.Equal("Edited", await h.ScalarAsync("SELECT Back FROM FlashcardCards WHERE Id = 'card-1';"));
        Assert.NotNull(await h.ScalarAsync("SELECT TrashId FROM FlashcardCards WHERE Id = 'card-1';"));
        Assert.Equal("deck", Assert.Single(await h.Fc.HeldAsync()).Kind);
    }

    [Fact]
    public async Task A_remote_delete_of_a_row_already_in_the_trash_changes_nothing()
    {
        await using var h = new FlashcardSyncHarness();
        await h.SeedAsync();
        var deck = (await h.BodyAsync(FlashcardSyncKinds.Deck, "deck-1"))!;
        var card = (await h.BodyAsync(FlashcardSyncKinds.Card, "card-1"))!;
        await h.Fc.Trash.DeleteAsync(new[] { new TrashDeleteRequest("deck", "deck-1") });

        var deckResult = await h[FlashcardSyncKinds.Deck].ApplyAsync("deck-1", null, deck, default);
        var cardResult = await h[FlashcardSyncKinds.Card].ApplyAsync("card-1", null, card, default);

        Assert.Equal(new SyncApplyResult(SyncApplyStatus.Applied), deckResult);
        Assert.Equal(new SyncApplyResult(SyncApplyStatus.Applied), cardResult);
        Assert.Single(await h.Fc.HeldAsync());
    }

    [Fact]
    public async Task A_kept_preset_reads_as_deleted_so_the_next_scan_sends_it_again()
    {
        await using var h = new FlashcardSyncHarness();
        await h.Fc.SeedDeckAsync(presetId: "p-used");
        await h.ExecAsync("INSERT INTO FlashcardPresets (Id, Name, CreatedAt, UpdatedAt) VALUES ('p-free', 'Free', $t, $t);", ("$t", FlashcardSyncHarness.Ts(FlashcardSyncHarness.Now)));
        var presets = await h.ScanAsync(FlashcardSyncKinds.Preset);
        var adapter = h[FlashcardSyncKinds.Preset];

        var used = await adapter.ApplyAsync("p-used", null, presets["p-used"], default);
        var free = await adapter.ApplyAsync("p-free", null, presets["p-free"], default);

        Assert.Equal(new SyncApplyResult(SyncApplyStatus.Applied), used);
        Assert.Equal(new SyncApplyResult(SyncApplyStatus.Applied), free);
        Assert.Equal(presets["p-used"], Assert.Single(await h.ScanAsync(FlashcardSyncKinds.Preset)).Value);
    }

    [Fact]
    public async Task A_kept_preset_comes_back_on_the_device_that_deleted_it()
    {
        var remote = new FakeSyncStore();
        var time = new ManualTimeProvider();
        await using var a = new FlashcardSyncDevice("a", remote, time);
        await using var b = new FlashcardSyncDevice("b", remote, time);
        await a.H.ExecAsync("INSERT INTO FlashcardPresets (Id, Name, CreatedAt, UpdatedAt) VALUES ('p', 'Shared', $t, $t);", ("$t", FlashcardSyncHarness.Ts(FlashcardSyncHarness.Now)));
        await FlashcardSyncDevice.SettleAsync(a, b);
        await b.H.Fc.SeedDeckAsync("deck-b", presetId: "other");
        await b.H.ExecAsync("UPDATE FlashcardDecks SET PresetId = 'p' WHERE Id = 'deck-b';");

        await a.H.ExecAsync("DELETE FROM FlashcardPresets WHERE Id = 'p';");
        await FlashcardSyncDevice.SettleAsync(a, b);

        Assert.Contains("p", (await a.H.ScanAsync(FlashcardSyncKinds.Preset)).Keys);
        Assert.Contains("deck-b", (await a.H.ScanAsync(FlashcardSyncKinds.Deck)).Keys);
    }

    [Fact]
    public async Task A_remote_delete_of_a_built_in_card_type_keeps_it()
    {
        await using var h = new FlashcardSyncHarness();
        var types = await h.ScanAsync(FlashcardSyncKinds.CardType);
        Assert.NotEmpty(types);
        var (id, body) = types.First();

        await h[FlashcardSyncKinds.CardType].ApplyAsync(id, null, body, default);

        Assert.Equal(body, await h.BodyAsync(FlashcardSyncKinds.CardType, id));
    }

    [Fact]
    public async Task Fractional_and_tiny_reals_read_back_exactly()
    {
        await using var a = new FlashcardSyncHarness();
        await using var b = new FlashcardSyncHarness();
        await a.SeedAsync();
        await b.SeedAsync();
        await a.ExecAsync("UPDATE FlashcardPresets SET DesiredRetention = 123456.789;");
        await a.ExecAsync("UPDATE FlashcardScheduling SET Stability = 0.1, Difficulty = 1e-7 WHERE CardId = 'card-1';");

        foreach (var (kind, id) in new[] { (FlashcardSyncKinds.Preset, "preset-standard"), (FlashcardSyncKinds.Schedule, "card-1") })
        {
            var body = (await a.BodyAsync(kind, id))!;
            var applied = await b[kind].ApplyAsync(id, body, await b.BodyAsync(kind, id), default);
            Assert.Equal(body, applied.StoredBody);
        }
        Assert.Equal(123456.789, Convert.ToDouble(await b.ScalarAsync("SELECT DesiredRetention FROM FlashcardPresets;")));
        Assert.Equal(0.1, Convert.ToDouble(await b.ScalarAsync("SELECT Stability FROM FlashcardScheduling;")));
        Assert.Equal(1e-7, Convert.ToDouble(await b.ScalarAsync("SELECT Difficulty FROM FlashcardScheduling;")));
    }

    [Fact]
    public async Task A_row_merged_with_itself_is_unchanged()
    {
        await using var h = new FlashcardSyncHarness();
        await h.Fc.SeedDeckAsync();
        var body = (await h.BodyAsync(FlashcardSyncKinds.Deck, "deck-1"))!;

        Assert.Equal(body, h[FlashcardSyncKinds.Deck].Merge(new SyncMergeInput("deck-1", null, body, Old, body, New)));
    }

    [Fact]
    public async Task A_row_merge_takes_each_side_s_change_in_either_order()
    {
        await using var h = new FlashcardSyncHarness();
        await h.Fc.SeedDeckAsync();
        var baseBody = (await h.BodyAsync(FlashcardSyncKinds.Deck, "deck-1"))!;
        var local = FlashcardSyncHarness.With(baseBody, "name", "Local name");
        var remote = FlashcardSyncHarness.With(FlashcardSyncHarness.With(baseBody, "icon", "leaf"), "name", "Remote name");
        var adapter = h[FlashcardSyncKinds.Deck];

        var one = adapter.Merge(new SyncMergeInput("deck-1", baseBody, local, Old, remote, New));
        var two = adapter.Merge(new SyncMergeInput("deck-1", baseBody, remote, New, local, Old));

        Assert.Equal(one, two);
        var merged = JsonNode.Parse(one)!;
        Assert.Equal("leaf", (string?)merged["icon"]);
        Assert.Equal("Remote name", (string?)merged["name"]);
    }
}
