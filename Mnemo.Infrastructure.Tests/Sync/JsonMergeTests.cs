using System.Text.Json.Nodes;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Merge;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Sync;

public sealed class JsonMergeTests
{
    private static readonly string Old = Hlc.Format(1000, 0, "a");
    private static readonly string New = Hlc.Format(2000, 0, "b");

    [Fact]
    public void Fields_changed_on_one_side_merge_and_the_newer_stamp_wins_a_clash()
    {
        var merged = JsonMerge.MergeObject(
            "{\"a\":1,\"b\":1,\"c\":1}",
            "{\"a\":2,\"b\":1,\"c\":5}", Old,
            "{\"a\":1,\"b\":3,\"c\":9}", New);

        Assert.Equal("{\"a\":2,\"b\":3,\"c\":9}", merged);
    }

    [Fact]
    public void A_field_removed_on_one_side_and_untouched_on_the_other_is_removed()
    {
        var merged = JsonMerge.MergeObject("{\"a\":1,\"b\":1}", "{\"a\":1}", Old, "{\"a\":1,\"b\":1}", New);

        Assert.Equal("{\"a\":1}", merged);
    }

    [Fact]
    public void Object_merge_gives_the_same_result_with_the_sides_swapped()
    {
        var left = JsonMerge.MergeObject("{\"a\":1}", "{\"a\":2,\"x\":1}", Old, "{\"a\":3,\"y\":1}", New);
        var right = JsonMerge.MergeObject("{\"a\":1}", "{\"a\":3,\"y\":1}", New, "{\"a\":2,\"x\":1}", Old);

        Assert.Equal(left, right);
    }

    private static string Doc(params (string Id, string Text)[] blocks) =>
        new JsonObject
        {
            ["title"] = "t",
            ["blocks"] = new JsonArray(blocks.Select(b => (JsonNode)new JsonObject { ["id"] = b.Id, ["text"] = b.Text }).ToArray()),
        }.ToJsonString();

    private static string Texts(string doc) =>
        string.Join(",", JsonNode.Parse(doc)!["blocks"]!.AsArray().Select(b => b!["id"] + ":" + b["text"]));

    [Fact]
    public void Edits_to_different_blocks_both_survive()
    {
        var b = Doc(("1", "one"), ("2", "two"));

        var merged = JsonMerge.MergeBlockDocument(b, Doc(("1", "ONE"), ("2", "two")), Old, Doc(("1", "one"), ("2", "TWO")), New);

        Assert.Equal("1:ONE,2:TWO", Texts(merged));
    }

    [Fact]
    public void Inserts_on_both_sides_are_kept_in_a_stable_order()
    {
        var b = Doc(("1", "one"), ("3", "three"));
        var local = Doc(("1", "one"), ("2", "two"), ("3", "three"));
        var remote = Doc(("1", "one"), ("3", "three"), ("4", "four"));

        var one = JsonMerge.MergeBlockDocument(b, local, Old, remote, New);
        var two = JsonMerge.MergeBlockDocument(b, remote, New, local, Old);

        Assert.Equal("1:one,2:two,3:three,4:four", Texts(one));
        Assert.Equal(one, two);
    }

    [Fact]
    public void The_same_block_edited_twice_is_kept_twice_and_the_same_way_on_both_devices()
    {
        var b = Doc(("1", "one"));

        var one = JsonMerge.MergeBlockDocument(b, Doc(("1", "mine")), Old, Doc(("1", "theirs")), New);
        var two = JsonMerge.MergeBlockDocument(b, Doc(("1", "theirs")), New, Doc(("1", "mine")), Old);

        Assert.Equal(one, two);
        var blocks = JsonNode.Parse(one)!["blocks"]!.AsArray();
        Assert.Equal(2, blocks.Count);
        Assert.Equal("theirs", blocks[0]!["text"]!.GetValue<string>());
        Assert.Equal("mine", blocks[1]!["text"]!.GetValue<string>());
        Assert.True(blocks[1]!["conflict"]!.GetValue<bool>());
    }

    [Fact]
    public void An_edit_beats_a_delete_of_the_same_block()
    {
        var b = Doc(("1", "one"), ("2", "two"));

        var merged = JsonMerge.MergeBlockDocument(b, Doc(("2", "two")), Old, Doc(("1", "edited"), ("2", "two")), New);

        Assert.Equal("1:edited,2:two", Texts(merged));
    }

    [Fact]
    public void A_delete_of_an_untouched_block_goes_through()
    {
        var b = Doc(("1", "one"), ("2", "two"));

        var merged = JsonMerge.MergeBlockDocument(b, Doc(("2", "two")), Old, b, New);

        Assert.Equal("2:two", Texts(merged));
    }

    [Fact]
    public void Without_a_base_the_blocks_of_both_sides_are_unioned()
    {
        var merged = JsonMerge.MergeBlockDocument(null, Doc(("1", "one")), Old, Doc(("2", "two")), New);

        Assert.Equal("1:one,2:two", Texts(merged));
    }
}
