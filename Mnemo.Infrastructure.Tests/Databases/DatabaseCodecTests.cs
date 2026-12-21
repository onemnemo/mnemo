using System.Text.Json;
using System.Text.Json.Nodes;
using Mnemo.Core.Identity;
using Mnemo.Infrastructure.Services.Databases.Model;

namespace Mnemo.Infrastructure.Tests.Databases;

public sealed class DatabaseCodecTests
{
    private static void AssertSameJson(string expected, string actual) =>
        Assert.True(JsonNode.DeepEquals(JsonNode.Parse(expected), JsonNode.Parse(actual)), $"Expected {expected} but got {actual}");

    // ---- Cells and values ---------------------------------------------------------------------

    [Fact]
    public void Each_tag_decodes_to_its_own_cell_type()
    {
        Assert.IsType<TextCell>(CellValueCodec.Decode("""{"t":"phone","v":"1"}"""));
        Assert.IsType<NumberCell>(CellValueCodec.Decode("""{"t":"number","v":1}"""));
        Assert.IsType<OptionCell>(CellValueCodec.Decode("""{"t":"status","v":"a"}"""));
        Assert.IsType<MultiCell>(CellValueCodec.Decode("""{"t":"multi","v":["a"]}"""));
        Assert.IsType<DateCell>(CellValueCodec.Decode("""{"t":"date","v":{"start":"2026-01-01"}}"""));
        Assert.IsType<CheckCell>(CellValueCodec.Decode("""{"t":"check","v":true}"""));
        Assert.IsType<RefCell>(CellValueCodec.Decode("""{"t":"ref","v":["n"]}"""));
    }

    [Fact]
    public void A_cell_this_build_cannot_read_is_kept_exactly_and_written_back_unchanged()
    {
        const string text = """{"t":"formula","v":{"expr":"a+b","n":1.50}}""";

        var cell = CellValueCodec.Decode(text);

        var raw = Assert.IsType<RawCell>(cell);
        Assert.Equal(text, CellValueCodec.Encode(raw));
    }

    [Fact]
    public void Unknown_keys_survive_in_the_cell_and_inside_a_date()
    {
        var cell = CellValueCodec.Decode("""{"t":"date","v":{"start":"2026-01-01","later":{"a":1}},"flag":true}""");

        var date = Assert.IsType<DateCell>(cell);
        Assert.NotNull(cell.Extra);
        Assert.NotNull(date.Value.Extra);
        AssertSameJson("""{"t":"date","v":{"start":"2026-01-01","later":{"a":1}},"flag":true}""", CellValueCodec.Encode(cell));
    }

    [Fact]
    public void Copying_a_cell_with_with_does_not_share_a_mutable_extra_dictionary()
    {
        var cell = (TextCell)CellValueCodec.Decode("""{"t":"text","v":"a","k":1}""");
        var copy = cell with { Value = "b" };

        Assert.IsNotType<Dictionary<string, JsonElement>>(copy.Extra);
        Assert.Equal("a", cell.Value);
        Assert.Equal("b", copy.Value);
    }

    [Fact]
    public void An_empty_value_is_read_as_valid_and_written_back_as_read()
    {
        foreach (var text in new[] { """{"t":"text","v":""}""", """{"t":"multi","v":[]}""", """{"t":"check","v":false}""", """{"t":"select","v":""}""" })
        {
            var cell = CellValueCodec.Decode(text);

            Assert.IsNotType<RawCell>(cell);
            Assert.True(cell.IsEmpty, text);
            Assert.Equal(text, CellValueCodec.Encode(cell));
        }
    }

    [Fact]
    public void A_nonempty_value_is_not_empty()
    {
        Assert.False(CellValueCodec.Decode("""{"t":"text","v":"x"}""").IsEmpty);
        Assert.False(CellValueCodec.Decode("""{"t":"check","v":true}""").IsEmpty);
        Assert.False(CellValueCodec.Decode("""{"t":"number","v":0}""").IsEmpty);
    }

    [Theory]
    [InlineData(0.0, "0")]
    [InlineData(-0.0, "0")]
    [InlineData(1.0, "1")]
    [InlineData(-1.5, "-1.5")]
    [InlineData(1e21, "1e+21")]
    [InlineData(1e20, "100000000000000000000")]
    [InlineData(1.5e-7, "1.5e-7")]
    [InlineData(1e-6, "0.000001")]
    [InlineData(123456.789, "123456.789")]
    [InlineData(9007199254740992.0, "9007199254740992")]
    [InlineData(double.Epsilon, "5e-324")]
    [InlineData(double.MaxValue, "1.7976931348623157e+308")]
    [InlineData(0.1 + 0.2, "0.30000000000000004")]
    public void A_number_is_written_in_its_canonical_form(double value, string expected)
    {
        Assert.Equal(expected, DatabaseJson.FormatNumber(value));
        Assert.Equal($$"""{"t":"number","v":{{expected}}}""", CellValueCodec.Encode(new NumberCell(value)));
        Assert.Equal(value == 0 ? 0 : value, ((NumberCell)CellValueCodec.Decode(CellValueCodec.Encode(new NumberCell(value)))).Value);
    }

    [Fact]
    public void A_number_that_is_not_finite_cannot_be_written()
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => CellValueCodec.Encode(new NumberCell(double.NaN)));
        Assert.Throws<ArgumentOutOfRangeException>(() => CellValueCodec.Encode(new NumberCell(double.PositiveInfinity)));
    }

    [Fact]
    public void A_number_too_large_for_a_double_is_kept_raw()
    {
        var cell = CellValueCodec.Decode("""{"t":"number","v":1e400}""");

        Assert.IsType<RawCell>(cell);
        Assert.Equal("""{"t":"number","v":1e400}""", CellValueCodec.Encode(cell));
    }

    [Fact]
    public void Values_round_trip_with_keys_in_order_and_one_bad_cell_costs_only_itself()
    {
        const string json = """{"b":{"t":"text","v":"x"},"title":{"t":"text","v":"ignored but kept"},"a":{"t":"number","v":2},"c":{"t":"multi","v":["x","x"]}}""";

        var values = CellValueCodec.DecodeValues(json);

        Assert.IsType<RawCell>(values["c"]);
        Assert.IsType<TextCell>(values["title"]);
        Assert.Equal(
            """{"a":{"t":"number","v":2},"b":{"t":"text","v":"x"},"c":{"t":"multi","v":["x","x"]},"title":{"t":"text","v":"ignored but kept"}}""",
            CellValueCodec.EncodeValues(values));
    }

    [Fact]
    public void Values_that_are_not_an_object_are_refused_and_empty_text_is_no_values()
    {
        Assert.Throws<JsonException>(() => CellValueCodec.DecodeValues("[1]"));
        Assert.ThrowsAny<JsonException>(() => CellValueCodec.DecodeValues("{"));
        Assert.Empty(CellValueCodec.DecodeValues(null));
        Assert.Empty(CellValueCodec.DecodeValues(""));
    }

    // ---- Properties and options -----------------------------------------------------------------

    private const string Properties = """
        [
          {"id":"title","name":"Name","type":"title","config":{},"deleted":false},
          {"id":"k3m9x2ab","name":"Status","type":"status","config":{"options":[
            {"id":"opt11111","name":"Not started","color":"grey","group":"todo"},
            {"id":"opt22222","name":"Done","color":"green","group":"done","deleted":true,"later":1}
          ],"default":"opt11111","newKey":{"a":1}},"deleted":false,"nextField":[1,2]},
          {"id":"n5r8t2wq","name":"Cost","description":"With tax","type":"number","config":{"format":"currency","decimals":0,"currency":"NOK","unit":"km"}}
        ]
        """;

    [Fact]
    public void Properties_round_trip_with_options_and_every_unknown_key()
    {
        var properties = DatabaseSchemaCodec.DecodeProperties(Properties);

        Assert.All(properties, p => Assert.False(p.IsRaw));
        AssertSameJson(Properties, DatabaseSchemaCodec.EncodeProperties(properties));
    }

    [Fact]
    public void A_zero_and_a_false_are_written_when_set_and_nothing_is_written_when_absent()
    {
        var properties = DatabaseSchemaCodec.DecodeProperties(Properties);

        var cost = properties[2].Item!;
        Assert.Equal(0, cost.Config!.Decimals);
        Assert.Null(cost.Deleted);
        var text = DatabaseSchemaCodec.EncodeProperties(properties);
        Assert.Contains("\"decimals\":0", text);
        Assert.DoesNotContain("\"hour12\"", text);

        var dated = DatabaseSchemaCodec.DecodeProperties("""[{"id":"d1111111","type":"date","config":{"hour12":false}}]""");
        Assert.Contains("\"hour12\":false", DatabaseSchemaCodec.EncodeProperties(dated));
    }

    [Theory]
    [InlineData("""{"name":"no id","type":"text"}""")]
    [InlineData("""{"id":"","name":"empty id"}""")]
    [InlineData("""{"id":5,"name":"id of the wrong type"}""")]
    [InlineData("""{"id":"p1111111","name":5}""")]
    [InlineData("""{"id":"p1111111","type":["text"]}""")]
    [InlineData("""{"id":"p1111111","config":[]}""")]
    [InlineData("""{"id":"p1111111","config":{"decimals":"2"}}""")]
    [InlineData("""{"id":"p1111111","config":{"decimals":1.5}}""")]
    [InlineData("""{"id":"p1111111","config":{"options":{}}}""")]
    [InlineData("""{"id":"p1111111","deleted":"no"}""")]
    [InlineData("""["not an object"]""")]
    [InlineData("""42""")]
    public void A_property_that_breaks_a_rule_is_kept_raw_in_place_and_the_others_still_read(string bad)
    {
        var json = $$"""[{"id":"first111","name":"A"},{{bad}},{"id":"last1111","name":"C"}]""";

        var properties = DatabaseSchemaCodec.DecodeProperties(json);

        Assert.Equal(3, properties.Count);
        Assert.False(properties[0].IsRaw);
        Assert.True(properties[1].IsRaw);
        Assert.False(properties[2].IsRaw);
        AssertSameJson(json, DatabaseSchemaCodec.EncodeProperties(properties));
    }

    [Fact]
    public void An_option_that_breaks_a_rule_is_kept_raw_and_does_not_spoil_its_property()
    {
        const string json = """[{"id":"p1111111","type":"select","config":{"options":[{"id":"o1111111","name":"A"},{"name":"no id"},{"id":"o3333333","color":7},{"id":"o4444444","name":"D"}]}}]""";

        var properties = DatabaseSchemaCodec.DecodeProperties(json);

        var options = properties[0].Item!.Config!.Options!;
        Assert.Equal([false, true, true, false], options.Select(o => o.IsRaw).ToArray());
        AssertSameJson(json, DatabaseSchemaCodec.EncodeProperties(properties));
    }

    [Fact]
    public void A_property_type_this_build_does_not_know_is_kept_typed_with_its_name()
    {
        var properties = DatabaseSchemaCodec.DecodeProperties("""[{"id":"p1111111","type":"relation","config":{"target":"x"}}]""");

        Assert.Equal("relation", properties[0].Item!.Type);
        AssertSameJson("""[{"id":"p1111111","type":"relation","config":{"target":"x"}}]""", DatabaseSchemaCodec.EncodeProperties(properties));
    }

    [Fact]
    public void The_value_tag_of_a_property_type_is_the_type_name_for_stored_types_only()
    {
        foreach (var type in new[] { "text", "number", "select", "multi", "status", "date", "check", "url", "email", "phone" })
            Assert.Equal(type, DatabaseNames.PropertyTypes.ValueTagOf(type));
        foreach (var type in new[] { "title", "created", "edited", "relation", null })
            Assert.Null(DatabaseNames.PropertyTypes.ValueTagOf(type));
    }

    [Fact]
    public void Properties_that_are_not_an_array_are_refused_and_empty_text_is_none()
    {
        Assert.Throws<JsonException>(() => DatabaseSchemaCodec.DecodeProperties("{}"));
        Assert.Empty(DatabaseSchemaCodec.DecodeProperties(null));
        Assert.Empty(DatabaseSchemaCodec.DecodeViews(""));
    }

    // ---- Views ------------------------------------------------------------------------------------

    private const string Views = """
        [
          {"id":"p8w2n5qr","name":"Table","layout":"table","order":"i","filters":[
              {"id":"f1111111","propertyId":"k3m9x2ab","condition":"is","value":"opt11111","extra":1},
              {"id":"f2222222","propertyId":"n5r8t2wq","condition":"gt","value":0}
            ],"sorts":[{"id":"s1111111","propertyId":"n5r8t2wq","direction":"desc","x":true}],
           "group":{"propertyId":"k3m9x2ab","hideEmpty":false,"y":1},"visible":["title","k3m9x2ab"],
           "widths":{"title":280,"k3m9x2ab":120.5},"openIn":"peek","ownerBlockId":null,"zoom":{"a":1}},
          {"id":"b2222222","name":"Board","layout":"board","order":"j","filters":[],"sorts":[],"group":null,
           "visible":[],"widths":{},"openIn":"page","ownerBlockId":null}
        ]
        """;

    [Fact]
    public void Views_round_trip_with_filters_sorts_group_and_every_unknown_key()
    {
        var views = DatabaseSchemaCodec.DecodeViews(Views);

        Assert.All(views, v => Assert.False(v.IsRaw));
        var table = views[0].Item!;
        Assert.False(table.Group!.HideEmpty);
        Assert.Equal(120.5, table.Widths!["k3m9x2ab"]);
        Assert.Null(table.OwnerBlockId);
        AssertSameJson(Views, DatabaseSchemaCodec.EncodeViews(views));
    }

    [Theory]
    [InlineData("""{"name":"no id"}""")]
    [InlineData("""{"id":"v1111111","layout":3}""")]
    [InlineData("""{"id":"v1111111","filters":{}}""")]
    [InlineData("""{"id":"v1111111","sorts":"asc"}""")]
    [InlineData("""{"id":"v1111111","group":"p"}""")]
    [InlineData("""{"id":"v1111111","group":{}}""")]
    [InlineData("""{"id":"v1111111","visible":["a",1]}""")]
    [InlineData("""{"id":"v1111111","widths":{"a":"wide"}}""")]
    [InlineData("""{"id":"v1111111","ownerBlockId":5}""")]
    public void A_view_that_breaks_a_rule_is_kept_raw_in_place(string bad)
    {
        var json = $$"""[{"id":"first111","group":null,"ownerBlockId":null},{{bad}},{"id":"last1111","group":null,"ownerBlockId":null}]""";

        var views = DatabaseSchemaCodec.DecodeViews(json);

        Assert.Equal([false, true, false], views.Select(v => v.IsRaw).ToArray());
        AssertSameJson(json, DatabaseSchemaCodec.EncodeViews(views));
    }

    [Fact]
    public void A_filter_or_sort_that_breaks_a_rule_is_kept_raw_and_does_not_spoil_its_view()
    {
        const string json = """[{"id":"v1111111","group":null,"ownerBlockId":null,"filters":[{"id":"f1111111","condition":"is"},{"condition":"is"},{"id":"f3333333","propertyId":9}],"sorts":[{"id":"s1111111"},{"direction":"asc"},{"id":"s3333333","direction":false}]}]""";

        var views = DatabaseSchemaCodec.DecodeViews(json);

        var view = views[0].Item!;
        Assert.Equal([false, true, true], view.Filters!.Select(f => f.IsRaw).ToArray());
        Assert.Equal([false, true, true], view.Sorts!.Select(s => s.IsRaw).ToArray());
        AssertSameJson(json, DatabaseSchemaCodec.EncodeViews(views));
    }

    [Fact]
    public void A_filter_value_can_be_any_json_and_stays_as_written()
    {
        const string json = """[{"id":"v1111111","group":null,"ownerBlockId":null,"filters":[{"id":"f1111111","value":null},{"id":"f2222222","value":{"start":"2026-01-01"}},{"id":"f3333333"}]}]""";

        var views = DatabaseSchemaCodec.DecodeViews(json);

        AssertSameJson(json, DatabaseSchemaCodec.EncodeViews(views));
        Assert.Null(views[0].Item!.Filters![2].Item!.Value);
        Assert.Equal(JsonValueKind.Null, views[0].Item!.Filters![0].Item!.Value!.Value.ValueKind);
    }

    // ---- Ids and extra ------------------------------------------------------------------------------

    [Fact]
    public void Collecting_ids_covers_properties_options_views_filters_sorts_and_raw_elements()
    {
        var properties = DatabaseSchemaCodec.DecodeProperties(Properties + "");
        var more = DatabaseSchemaCodec.DecodeProperties("""[{"id":"rawprop1","config":[]},{"id":"p1111111","type":"select","config":{"options":[{"id":"rawopt11","color":1}]}}]""");
        var views = DatabaseSchemaCodec.DecodeViews(Views);

        var ids = DatabaseSchemaCodec.CollectIds([.. properties, .. more], views);

        foreach (var id in new[] { "title", "k3m9x2ab", "opt11111", "opt22222", "n5r8t2wq", "rawprop1", "p1111111", "rawopt11", "p8w2n5qr", "f1111111", "f2222222", "s1111111", "b2222222" })
            Assert.Contains(id, ids);
    }

    [Fact]
    public void A_minted_id_is_eight_characters_from_the_sid_alphabet_and_is_not_taken()
    {
        var taken = DatabaseSchemaCodec.CollectIds(DatabaseSchemaCodec.DecodeProperties(Properties), DatabaseSchemaCodec.DecodeViews(Views));
        var sids = new SidGenerator();

        for (var i = 0; i < 500; i++)
        {
            var id = sids.Next(taken, DatabaseNames.ItemIdLength);

            Assert.Equal(8, id.Length);
            Assert.True(Sid.IsWellFormed(id, 8));
            Assert.True(taken.Add(id));
        }
    }

    [Fact]
    public void The_reserved_title_id_is_not_a_sid_of_the_minted_length()
    {
        Assert.NotEqual(DatabaseNames.ItemIdLength, DatabaseNames.TitlePropertyId.Length);
        Assert.False(Sid.IsWellFormed(DatabaseNames.TitlePropertyId, DatabaseNames.ItemIdLength));
    }

    [Fact]
    public void Extra_fields_round_trip_and_nothing_is_stored_when_there_are_none()
    {
        var extra = DatabaseSchemaCodec.DecodeExtra("""{"zeta":1,"alpha":{"b":[1]}}""");

        Assert.Equal("""{"alpha":{"b":[1]},"zeta":1}""", DatabaseSchemaCodec.EncodeExtra(extra));
        Assert.Null(DatabaseSchemaCodec.DecodeExtra(null));
        Assert.Null(DatabaseSchemaCodec.EncodeExtra(null));
        Assert.Null(DatabaseSchemaCodec.EncodeExtra(DatabaseSchemaCodec.DecodeExtra("{}")));
        Assert.Throws<JsonException>(() => DatabaseSchemaCodec.DecodeExtra("[]"));
    }
}
