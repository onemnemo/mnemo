using System.Text.Json.Nodes;
using Mnemo.Sync;
using Mnemo.Sync.Merge;
using Xunit;

namespace Mnemo.Sync.Tests;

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

    private static JsonObject Run(string text, bool bold = false) =>
        new() { ["kind"] = "text", ["text"] = text, ["style"] = new JsonObject { ["bold"] = bold } };

    private static string Note(params (string Id, JsonObject[] Spans)[] blocks) =>
        new JsonObject
        {
            ["title"] = "t",
            ["blocks"] = new JsonArray(blocks.Select(b => (JsonNode)new JsonObject
            {
                ["id"] = b.Id,
                ["type"] = "Text",
                ["spans"] = new JsonArray(b.Spans.Select(s => (JsonNode)s.DeepClone()).ToArray()),
            }).ToArray()),
        }.ToJsonString();

    private static string Line(string id, string text) => Note((id, new[] { Run(text) }));

    private static string Plain(JsonNode block) =>
        string.Concat(block["spans"]!.AsArray().Select(s => s!["text"]?.GetValue<string>() ?? "[atom]"));

    private static JsonArray Blocks(string doc) => JsonNode.Parse(doc)!["blocks"]!.AsArray();

    [Fact]
    public void Words_both_sides_added_at_the_end_are_kept_once()
    {
        var b = Line("1", "line w0");

        var one = JsonMerge.MergeBlockDocument(b, Line("1", "line w0 w1"), Old, Line("1", "line w0 w1 w2"), New);
        var two = JsonMerge.MergeBlockDocument(b, Line("1", "line w0 w1 w2"), New, Line("1", "line w0 w1"), Old);

        Assert.Equal(one, two);
        Assert.Equal("line w0 w1 w2", Plain(Assert.Single(Blocks(one))!));
    }

    [Fact]
    public void Two_inserts_that_only_share_their_first_word_are_both_kept_whole()
    {
        var b = Line("1", "go");

        var one = JsonMerge.MergeBlockDocument(b, Line("1", "go and buy milk"), Old, Line("1", "go and sell eggs"), New);
        var two = JsonMerge.MergeBlockDocument(b, Line("1", "go and sell eggs"), New, Line("1", "go and buy milk"), Old);

        Assert.Equal(one, two);
        Assert.Equal("go and buy milk and sell eggs", Plain(Assert.Single(Blocks(one))!));
    }

    [Fact]
    public void A_block_one_side_holds_as_a_criss_cross_ancestor_had_it_takes_the_other_side_whole()
    {
        // p and q each edited one block and then merged the edit of the other. The edit of p is the merge base. The
        // edit of q is the older concurrent ancestor. After that q replaced the word it had added.
        var fromP = Note(("1", new[] { Run("a b") }), ("2", new[] { Run("x") }));
        var fromQ = Note(("1", new[] { Run("a") }), ("2", new[] { Run("x y") }));
        var local = Note(("1", new[] { Run("a b c") }), ("2", new[] { Run("x y") }));
        var remote = Note(("1", new[] { Run("a b") }), ("2", new[] { Run("x z") }));

        var one = JsonMerge.MergeBlockDocument(fromP, local, Old, remote, New, olderBases: new[] { fromQ });
        var two = JsonMerge.MergeBlockDocument(fromP, remote, New, local, Old, olderBases: new[] { fromQ });

        Assert.Equal(one, two);
        var blocks = Blocks(one);
        Assert.Equal(new[] { "a b c", "x z" }, blocks.Select(block => Plain(block!)).ToArray());
    }

    [Fact]
    public void Edits_to_different_parts_of_one_paragraph_merge_into_one_paragraph()
    {
        var b = Line("1", "The cat sat on the mat.");

        var one = JsonMerge.MergeBlockDocument(b, Line("1", "The black cat sat on the mat."), Old, Line("1", "The cat sat on the red mat."), New);
        var two = JsonMerge.MergeBlockDocument(b, Line("1", "The cat sat on the red mat."), New, Line("1", "The black cat sat on the mat."), Old);

        Assert.Equal(one, two);
        var blocks = Blocks(one);
        Assert.Single(blocks);
        Assert.Equal("The black cat sat on the red mat.", Plain(blocks[0]!));
    }

    [Theory]
    [InlineData("今日は雨です。", "今日は大雨です。", "今日は雨でした。", "今日は大雨でした。")]
    [InlineData("我们明天去公园。", "我们明天早上去公园。", "我们明天去大公园。", "我们明天早上去大公园。")]
    [InlineData("วันนี้ฝนตก", "วันนี้ฝนตกหนัก", "เมื่อวันนี้ฝนตก", "เมื่อวันนี้ฝนตกหนัก")]
    public void Edits_in_different_parts_of_a_sentence_without_spaces_merge(string text, string local, string remote, string expected)
    {
        var one = JsonMerge.MergeBlockDocument(Line("1", text), Line("1", local), Old, Line("1", remote), New);
        var two = JsonMerge.MergeBlockDocument(Line("1", text), Line("1", remote), New, Line("1", local), Old);

        Assert.Equal(one, two);
        var blocks = Blocks(one);
        Assert.Single(blocks);
        Assert.Equal(expected, Plain(blocks[0]!));
    }

    [Theory]
    [InlineData("東京に", "京都に", "東京駅に")]
    [InlineData("ตก", "ต่ก", "ตขก")]
    public void Characters_added_at_the_same_spot_in_a_script_without_spaces_keep_both_copies(string text, string local, string remote)
    {
        var one = JsonMerge.MergeBlockDocument(Line("1", text), Line("1", local), Old, Line("1", remote), New);
        var two = JsonMerge.MergeBlockDocument(Line("1", text), Line("1", remote), New, Line("1", local), Old);

        Assert.Equal(one, two);
        var texts = Blocks(one).Select(b => Plain(b!)).ToList();
        Assert.Equal(2, texts.Count);
        Assert.Contains(local, texts);
        Assert.Contains(remote, texts);
    }

    [Fact]
    public void Text_added_at_the_same_spot_on_both_sides_is_kept_with_the_older_first()
    {
        var b = Line("1", "Notes:");

        var one = JsonMerge.MergeBlockDocument(b, Line("1", "Notes: first"), Old, Line("1", "Notes: second"), New);
        var two = JsonMerge.MergeBlockDocument(b, Line("1", "Notes: second"), New, Line("1", "Notes: first"), Old);

        Assert.Equal(one, two);
        var blocks = Blocks(one);
        Assert.Single(blocks);
        Assert.Equal("Notes: first second", Plain(blocks[0]!));
    }

    [Fact]
    public void The_same_words_changed_differently_keep_both_copies()
    {
        var b = Line("1", "Meet at noon.");

        var one = JsonMerge.MergeBlockDocument(b, Line("1", "Meet at three."), Old, Line("1", "Meet at five."), New);
        var two = JsonMerge.MergeBlockDocument(b, Line("1", "Meet at five."), New, Line("1", "Meet at three."), Old);

        Assert.Equal(one, two);
        var blocks = Blocks(one);
        Assert.Equal(2, blocks.Count);
        Assert.Equal("Meet at five.", Plain(blocks[0]!));
        Assert.Equal("Meet at three.", Plain(blocks[1]!));
        Assert.True(blocks[1]!["conflict"]!.GetValue<bool>());
    }

    [Fact]
    public void Formatting_on_one_side_and_typing_on_the_other_both_apply()
    {
        var b = Note(("1", new[] { Run("bold this and type") }));
        var local = Note(("1", new[] { Run("bold this", bold: true), Run(" and type") }));
        var remote = Note(("1", new[] { Run("bold this and type here") }));

        var merged = JsonMerge.MergeBlockDocument(b, local, Old, remote, New);

        var spans = Blocks(merged)[0]!["spans"]!.AsArray();
        Assert.Equal(2, spans.Count);
        Assert.Equal("bold this", spans[0]!["text"]!.GetValue<string>());
        Assert.True(spans[0]!["style"]!["bold"]!.GetValue<bool>());
        Assert.Equal(" and type here", spans[1]!["text"]!.GetValue<string>());
    }

    [Fact]
    public void A_type_change_on_one_side_and_typing_on_the_other_both_apply()
    {
        var b = Line("1", "Title");
        var local = JsonNode.Parse(b)!;
        local["blocks"]![0]!["type"] = "Heading1";

        var merged = JsonMerge.MergeBlockDocument(b, local.ToJsonString(), Old, Line("1", "Title here"), New);

        var block = Blocks(merged).Single()!;
        Assert.Equal("Heading1", block["type"]!.GetValue<string>());
        Assert.Equal("Title here", Plain(block));
    }

    [Fact]
    public void Edits_to_different_nested_items_of_one_list_item_both_survive()
    {
        static string Nested(string first, string second) => new JsonObject
        {
            ["blocks"] = new JsonArray(new JsonObject
            {
                ["id"] = "p",
                ["spans"] = new JsonArray(Run("parent")),
                ["children"] = new JsonArray(
                    new JsonObject { ["id"] = "c1", ["spans"] = new JsonArray(Run(first)) },
                    new JsonObject { ["id"] = "c2", ["spans"] = new JsonArray(Run(second)) }),
            }),
        }.ToJsonString();

        var merged = JsonMerge.MergeBlockDocument(Nested("a", "b"), Nested("A", "b"), Old, Nested("a", "B"), New);

        var children = Blocks(merged).Single()!["children"]!.AsArray();
        Assert.Equal("A,B", string.Join(",", children.Select(c => Plain(c!))));
    }

    [Fact]
    public void A_word_rewritten_on_both_sides_is_not_spliced_from_the_two_versions()
    {
        var b = Line("1", "Due at noon today.");

        var merged = JsonMerge.MergeBlockDocument(b, Line("1", "Due at nine today."), Old, Line("1", "Due at none today."), New);

        Assert.Equal(2, Blocks(merged).Count);
    }
}
