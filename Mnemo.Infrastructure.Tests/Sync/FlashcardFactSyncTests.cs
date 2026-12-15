using System.Text.Json.Nodes;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;
using Mnemo.Sync;
using Mnemo.Sync.Tests;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Sync;

public sealed class FlashcardFactSyncTests
{
    private readonly FakeSyncStore _remote = new();
    private readonly ManualTimeProvider _time = new();

    private FlashcardSyncDevice Device(string id) => new(id, _remote, _time);

    private static Task SetValuesAsync(FlashcardSyncHarness h, string values) =>
        h.ExecAsync("UPDATE FlashcardFacts SET ValuesJson = $v WHERE Id = 'fact-1';", ("$v", values));

    private static async Task<JsonObject> ValuesAsync(FlashcardSyncHarness h) =>
        JsonNode.Parse((string)(await h.ScalarAsync("SELECT ValuesJson FROM FlashcardFacts WHERE Id = 'fact-1';"))!)!.AsObject();

    private static async Task<JsonObject?> ConflictsAsync(FlashcardSyncHarness h) =>
        await h.ScalarAsync("SELECT ExtraJson FROM FlashcardFacts WHERE Id = 'fact-1';") is string extra
            ? JsonNode.Parse(extra)![FlashcardFact.SyncConflictsKey] as JsonObject
            : null;

    [Fact]
    public async Task Edits_to_different_fields_of_one_fact_both_arrive()
    {
        await using var a = Device("a");
        await using var b = Device("b");
        await a.H.SeedAsync();
        await FlashcardSyncDevice.SettleAsync(a, b);

        await SetValuesAsync(a.H, """{"front":"Question","back":"A"}""");
        await SetValuesAsync(b.H, """{"front":"Q","back":"Answer"}""");
        await a.RunAsync();
        await b.RunAsync();
        await FlashcardSyncDevice.SettleAsync(a, b);

        var values = await ValuesAsync(a.H);
        Assert.Equal("Question", values["front"]!.GetValue<string>());
        Assert.Equal("Answer", values["back"]!.GetValue<string>());
        Assert.Equal(values.ToJsonString(), (await ValuesAsync(b.H)).ToJsonString());
        Assert.Null(await ConflictsAsync(a.H));
    }

    [Fact]
    public async Task A_field_both_devices_changed_keeps_the_newer_text_and_marks_the_other()
    {
        await using var a = Device("a");
        await using var b = Device("b");
        await a.H.SeedAsync();
        await FlashcardSyncDevice.SettleAsync(a, b);

        await SetValuesAsync(a.H, """{"front":"Q","back":"from a"}""");
        await a.RunAsync();
        _time.Advance(TimeSpan.FromSeconds(10));
        await SetValuesAsync(b.H, """{"front":"Q","back":"from b"}""");
        await b.RunAsync();
        await FlashcardSyncDevice.SettleAsync(a, b);

        Assert.Equal("from b", (await ValuesAsync(a.H))["back"]!.GetValue<string>());
        Assert.Equal("from a", (await ConflictsAsync(a.H))!["back"]!.GetValue<string>());
        Assert.Equal((await ConflictsAsync(a.H))!.ToJsonString(), (await ConflictsAsync(b.H))!.ToJsonString());
    }

    [Fact]
    public async Task A_mark_settled_on_one_device_stays_settled_when_the_other_edits_another_field()
    {
        await using var a = Device("a");
        await using var b = Device("b");
        await a.H.SeedAsync();
        await FlashcardSyncDevice.SettleAsync(a, b);
        await SetValuesAsync(a.H, """{"front":"Q","back":"from a"}""");
        await a.RunAsync();
        _time.Advance(TimeSpan.FromSeconds(10));
        await SetValuesAsync(b.H, """{"front":"Q","back":"from b"}""");
        await b.RunAsync();
        await FlashcardSyncDevice.SettleAsync(a, b);
        Assert.NotNull(await ConflictsAsync(a.H));

        _time.Advance(TimeSpan.FromSeconds(10));
        await a.H.ExecAsync("UPDATE FlashcardFacts SET ExtraJson = NULL WHERE Id = 'fact-1';");
        await SetValuesAsync(b.H, """{"front":"Question","back":"from b"}""");
        await a.RunAsync();
        await b.RunAsync();
        await FlashcardSyncDevice.SettleAsync(a, b);

        Assert.Null(await ConflictsAsync(a.H));
        Assert.Null(await ConflictsAsync(b.H));
        Assert.Equal("Question", (await ValuesAsync(a.H))["front"]!.GetValue<string>());
        Assert.Equal((await ValuesAsync(a.H)).ToJsonString(), (await ValuesAsync(b.H)).ToJsonString());
    }

    [Fact]
    public void A_field_one_side_removed_and_the_other_changed_keeps_the_newer_and_marks_only_text()
    {
        static string Row(string values) => new JsonObject { ["deckId"] = "deck-1", ["valuesJson"] = values }.ToJsonString();
        var older = Hlc.Format(1000, 0, "a");
        var newer = Hlc.Format(2000, 0, "b");
        var b = Row("""{"front":"Q","back":"A"}""");
        var removed = Row("""{"front":"Q"}""");
        var changed = Row("""{"front":"Q","back":"A2"}""");

        // The newer side removed the field. The changed text is kept beside it.
        var removedWins = JsonNode.Parse(FlashcardFactMerge.Merge(new SyncMergeInput("fact-1", b, changed, older, removed, newer)))!.AsObject();
        Assert.Equal("""{"front":"Q"}""", removedWins["valuesJson"]!.GetValue<string>());
        Assert.Equal("A2", removedWins["extra"]![FlashcardFact.SyncConflictsKey]!["back"]!.GetValue<string>());

        // The newer side changed the field. A removed field has no text to mark.
        var changedWins = JsonNode.Parse(FlashcardFactMerge.Merge(new SyncMergeInput("fact-1", b, removed, older, changed, newer)))!.AsObject();
        Assert.Contains("A2", changedWins["valuesJson"]!.GetValue<string>());
        Assert.Null(changedWins["extra"]);
    }

    [Fact]
    public void A_side_holding_an_older_ancestors_text_is_not_marked()
    {
        static string Row(string values) => new JsonObject { ["deckId"] = "deck-1", ["valuesJson"] = values }.ToJsonString();
        var older = Hlc.Format(1000, 0, "a");
        var newer = Hlc.Format(2000, 0, "b");
        var ancestor = Row("""{"front":"Q","back":"first"}""");
        var b = Row("""{"front":"Q","back":"second"}""");
        var stale = Row("""{"front":"Q","back":"first"}""");
        var changed = Row("""{"front":"Q","back":"third"}""");

        foreach (var (local, localHlc, remote, remoteHlc) in new[] { (stale, newer, changed, older), (changed, older, stale, newer) })
        {
            var merged = JsonNode.Parse(FlashcardFactMerge.Merge(new SyncMergeInput("fact-1", b, local, localHlc, remote, remoteHlc) { OlderBaseBodies = [ancestor] }))!.AsObject();
            Assert.Contains("third", merged["valuesJson"]!.GetValue<string>());
            Assert.Null(merged["extra"]);
        }
    }

    [Fact]
    public void The_merge_is_the_same_whichever_side_is_local()
    {
        static string Row(string values, string? extra = null) =>
            new JsonObject { ["deckId"] = "deck-1", ["valuesJson"] = values, ["extra"] = extra is null ? null : JsonNode.Parse(extra) }.ToJsonString();
        var older = Hlc.Format(1000, 0, "a");
        var newer = Hlc.Format(2000, 0, "b");
        var b = Row("""{"front":"Q","back":"A"}""", """{"syncConflicts":{"front":"old"}}""");
        var l = Row("""{"front":"Q2","back":"from a"}""");
        var r = Row("""{"front":"Q","back":"from b"}""", """{"syncConflicts":{"front":"old"}}""");

        var one = FlashcardFactMerge.Merge(new SyncMergeInput("fact-1", b, l, older, r, newer));
        var two = FlashcardFactMerge.Merge(new SyncMergeInput("fact-1", b, r, newer, l, older));

        Assert.Equal(one, two);
        var merged = JsonNode.Parse(one)!;
        var values = JsonNode.Parse(merged["valuesJson"]!.GetValue<string>())!;
        Assert.Equal("Q2", values["front"]!.GetValue<string>());
        Assert.Equal("from b", values["back"]!.GetValue<string>());
        // Device a dismissed the old mark on front. The new conflict on back is marked.
        Assert.Equal("""{"back":"from a"}""", merged["extra"]![FlashcardFact.SyncConflictsKey]!.ToJsonString());
    }
}
