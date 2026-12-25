using System.Net;
using System.Text.Json;
using Mnemo.Infrastructure.Services.Databases.Model;
using static Mnemo.Host.Tests.Databases.DatabaseHttp;

namespace Mnemo.Host.Tests.Databases;

/// <summary>
/// What a schema edit returns under <c>previous</c> and <c>POST /api/databases/{id}/schema/restore</c> that restores
/// those fields. Covers field level compare and set, skipped stale changes and keys this build does not know.
/// </summary>
public sealed class DatabaseSchemaRestoreTests
{
    private const string Properties =
        """
        [
          {"id":"title","name":"Name","type":"title","config":{}},
          {"id":"txt11111","name":"Notes","type":"text","config":{"format":"plain"},"zzz":{"keep":1}},
          {"id":"num11111","name":"Count","type":"number","config":{"format":"plain"},"zzz":{"keep":3}},
          {"id":"sel11111","name":"Pick","type":"select","config":{"decimals":2,"hold":"x","options":[
            {"id":"opt11111","name":"One","color":"red","future":true},
            {"id":"opt22222","name":"Two"},
            {"id":"opt33333","name":"Three"}]},"zzz":{"keep":2}}
        ]
        """;

    private const string Views =
        """
        [
          {"id":"vw111111","name":"Table","layout":"table","order":"i","filters":[],"sorts":[],"group":null,"visible":["title","txt11111"],"widths":{},"openIn":"peek","ownerBlockId":null},
          {"id":"vw222222","name":"All","layout":"table","order":"j","filters":[],"sorts":[],"group":null,"widths":{},"openIn":"peek","ownerBlockId":null}
        ]
        """;

    private static Task<DatabaseHttpHarness> SeedAsync(string placement = DatabaseNames.PlacementPage, string properties = Properties, string views = Views, string title = "Old title") =>
        StartWithDatabaseAsync(properties, views, placement: placement, title: placement == DatabaseNames.PlacementInline ? title : string.Empty);

    private static Task<HttpResponseMessage> PutAsync(DatabaseHttpHarness h, string path, string json) => h.Client.PutAsync("/api/databases/db-1" + path, Body(json));

    private static Task<HttpResponseMessage> PostAsync(DatabaseHttpHarness h, string path, string json) => h.Client.PostAsync("/api/databases/db-1" + path, Body(json));

    private static Task<HttpResponseMessage> RestoreAsync(DatabaseHttpHarness h, string changes) => PostAsync(h, "/schema/restore", $$"""{"changes":{{changes}}}""");

    private static string[] OptionIds(JsonElement database) =>
        [.. Prop(database, "sel11111").GetProperty("config").GetProperty("options").EnumerateArray().Select(o => o.GetProperty("id").GetString()!)];

    [Fact]
    public async Task A_property_edit_reports_the_stored_value_of_each_changed_field_only()
    {
        await using var h = await SeedAsync();

        var answer = await ReadAsync(await PutAsync(h, "/properties/num11111", """{"set":{"name":"Total","format":"percent"}}"""));

        var property = answer.GetProperty("previous").GetProperty("properties").EnumerateArray().Single();
        Assert.Equal("num11111", property.GetProperty("id").GetString());
        Assert.Equal("Count", property.GetProperty("fields").GetProperty("name").GetString());
        Assert.Equal("plain", property.GetProperty("fields").GetProperty("format").GetString());
        Assert.Equal(2, property.GetProperty("fields").EnumerateObject().Count());
    }

    [Fact]
    public async Task An_edit_that_changes_nothing_has_no_previous()
    {
        await using var h = await SeedAsync();

        var answer = await ReadAsync(await PutAsync(h, "/properties/txt11111", """{"set":{"name":"Notes"}}"""));

        Assert.False(answer.TryGetProperty("previous", out _));
    }

    [Fact]
    public async Task An_option_edit_and_move_report_the_old_fields_and_the_old_place()
    {
        await using var h = await SeedAsync();

        var edited = await ReadAsync(await PutAsync(h, "/properties/sel11111/options/opt11111", """{"set":{"name":"Uno"},"clear":["color"]}"""));
        var option = edited.GetProperty("previous").GetProperty("options").EnumerateArray().Single();
        Assert.Equal("opt11111", option.GetProperty("optionId").GetString());
        Assert.Equal("One", option.GetProperty("fields").GetProperty("name").GetString());
        Assert.Equal("red", option.GetProperty("fields").GetProperty("color").GetString());

        var moved = await ReadAsync(await PutAsync(h, "/properties/sel11111/options/opt33333/position", "{}"));
        var place = moved.GetProperty("previous").GetProperty("options").EnumerateArray().Single();
        Assert.Equal("opt22222", place.GetProperty("fields").GetProperty("afterOptionId").GetString());
    }

    [Fact]
    public async Task Views_report_their_changed_fields_a_removed_view_with_its_index_and_an_added_view()
    {
        await using var h = await SeedAsync();

        var renamed = await ReadAsync(await PutAsync(h, "/views/vw222222", """{"set":{"name":"Everything"}}"""));
        Assert.Equal("All", renamed.GetProperty("previous").GetProperty("views").EnumerateArray().Single().GetProperty("fields").GetProperty("name").GetString());

        var added = await ReadAsync(await PostAsync(h, "/views", """{"name":"Board","layout":"board"}"""));
        Assert.Single(added.GetProperty("previous").GetProperty("addedViews").EnumerateArray());

        var removed = await ReadAsync(await h.Client.DeleteAsync("/api/databases/db-1/views/vw111111"));
        var gone = removed.GetProperty("previous").GetProperty("removedViews").EnumerateArray().Single();
        Assert.Equal(0, gone.GetProperty("index").GetInt32());
        Assert.Equal("vw111111", gone.GetProperty("view").GetProperty("id").GetString());
    }

    [Fact]
    public async Task Renaming_an_inline_database_reports_the_old_title()
    {
        await using var h = await SeedAsync(DatabaseNames.PlacementInline);

        var answer = await ReadAsync(await PutAsync(h, "/title", """{"title":"New title"}"""));

        Assert.Equal("Old title", answer.GetProperty("previous").GetProperty("title").GetString());
    }

    [Fact]
    public async Task Added_properties_and_options_are_reported_by_id()
    {
        await using var h = await SeedAsync();

        var property = await ReadAsync(await PostAsync(h, "/properties", """{"name":"Due","type":"date"}"""));
        var option = await ReadAsync(await PostAsync(h, "/properties/sel11111/options", """{"name":"Four"}"""));

        var id = property.GetProperty("previous").GetProperty("addedProperties")[0].GetString();
        Assert.Contains(property.GetProperty("properties").EnumerateArray(), p => p.GetProperty("id").GetString() == id);
        var added = option.GetProperty("previous").GetProperty("addedOptions").EnumerateArray().Single();
        Assert.Equal("sel11111", added.GetProperty("propertyId").GetString());
        Assert.Equal(4, OptionIds(option).Length);
    }

    [Fact]
    public async Task Restoring_a_property_puts_the_named_fields_back_and_leaves_every_other_key()
    {
        await using var h = await SeedAsync();
        await ReadAsync(await PutAsync(h, "/properties/num11111", """{"set":{"name":"Total","format":"percent"}}"""));

        var answer = await ReadAsync(await RestoreAsync(h, """[{"kind":"property","propertyId":"num11111","expect":{"name":"Total","format":"percent"},"set":{"name":"Count","format":"plain"}}]"""));

        Assert.Equal([0], answer.GetProperty("applied").EnumerateArray().Select(i => i.GetInt32()));
        var property = Prop(answer.GetProperty("database"), "num11111");
        Assert.Equal("Count", property.GetProperty("name").GetString());
        Assert.Equal("plain", property.GetProperty("config").GetProperty("format").GetString());
        Assert.Equal(3, property.GetProperty("zzz").GetProperty("keep").GetInt32());
    }

    [Theory]
    [InlineData("currency", "USD")]
    [InlineData("unit", "km")]
    public async Task A_currency_and_a_unit_are_taken_back_and_put_back(string field, string value)
    {
        await using var h = await SeedAsync();
        var edited = await ReadAsync(await PutAsync(h, "/properties/num11111", $$"""{"set":{"format":"{{field}}","{{field}}":"{{value}}"} }"""));
        var before = edited.GetProperty("previous").GetProperty("properties").EnumerateArray().Single().GetProperty("fields");
        Assert.Equal(JsonValueKind.Null, before.GetProperty(field).ValueKind);

        var undone = await ReadAsync(await RestoreAsync(h, $$"""[{"kind":"property","propertyId":"num11111","expect":{"format":"{{field}}","{{field}}":"{{value}}"},"set":{"format":"plain"},"clear":["{{field}}"]}]"""));
        var config = Prop(undone.GetProperty("database"), "num11111").GetProperty("config");
        Assert.Equal("plain", config.GetProperty("format").GetString());
        Assert.False(config.TryGetProperty(field, out _));

        var redone = await ReadAsync(await RestoreAsync(h, $$"""[{"kind":"property","propertyId":"num11111","expect":{"format":"plain","{{field}}":null},"set":{"format":"{{field}}","{{field}}":"{{value}}"} }]"""));
        Assert.Equal(value, Prop(redone.GetProperty("database"), "num11111").GetProperty("config").GetProperty(field).GetString());
    }

    [Fact]
    public async Task A_description_is_taken_back_and_put_back()
    {
        await using var h = await SeedAsync();
        var edited = await ReadAsync(await PutAsync(h, "/properties/num11111", """{"set":{"description":"Hours"}}"""));
        var before = edited.GetProperty("previous").GetProperty("properties").EnumerateArray().Single().GetProperty("fields");
        Assert.Equal(JsonValueKind.Null, before.GetProperty("description").ValueKind);

        var undone = await ReadAsync(await RestoreAsync(h, """[{"kind":"property","propertyId":"num11111","expect":{"description":"Hours"},"set":{},"clear":["description"]}]"""));
        Assert.False(Prop(undone.GetProperty("database"), "num11111").TryGetProperty("description", out _));

        var redone = await ReadAsync(await RestoreAsync(h, """[{"kind":"property","propertyId":"num11111","expect":{"description":null},"set":{"description":"Hours"}}]"""));
        Assert.Equal("Hours", Prop(redone.GetProperty("database"), "num11111").GetProperty("description").GetString());

        var tooLong = await ReadAsync(await RestoreAsync(h, $$"""[{"kind":"property","propertyId":"num11111","expect":{"description":"Hours"},"set":{"description":"{{new string('a', 281)}}"} }]"""));
        Assert.Empty(tooLong.GetProperty("applied").EnumerateArray());
    }

    [Fact]
    public async Task A_description_longer_than_this_build_writes_does_not_stop_other_fields()
    {
        var longText = new string('a', 300);
        await using var h = await SeedAsync(properties: Properties.Replace("\"name\":\"Count\"", $"\"name\":\"Count\",\"description\":\"{longText}\"", StringComparison.Ordinal));
        await ReadAsync(await PutAsync(h, "/properties/num11111", """{"set":{"name":"Total"}}"""));

        var undone = await ReadAsync(await RestoreAsync(h, """[{"kind":"property","propertyId":"num11111","expect":{"name":"Total"},"set":{"name":"Count"}}]"""));

        var property = Prop(undone.GetProperty("database"), "num11111");
        Assert.Equal("Count", property.GetProperty("name").GetString());
        Assert.Equal(longText, property.GetProperty("description").GetString());
    }

    [Fact]
    public async Task A_field_changed_since_is_skipped_and_the_rest_apply()
    {
        await using var h = await SeedAsync();
        await ReadAsync(await PutAsync(h, "/properties/txt11111", """{"set":{"name":"Elsewhere"}}"""));

        var answer = await ReadAsync(await RestoreAsync(h, """
            [
              {"kind":"property","propertyId":"txt11111","expect":{"name":"Memo"},"set":{"name":"Notes"}},
              {"kind":"property","propertyId":"sel11111","expect":{"name":"Pick"},"set":{"name":"Choice"}},
              {"kind":"property","propertyId":"gone1111","expect":{"name":"a"},"set":{"name":"b"}},
              {"kind":"nope"}
            ]
            """));

        Assert.Equal([1], answer.GetProperty("applied").EnumerateArray().Select(i => i.GetInt32()));
        var skipped = answer.GetProperty("skipped").EnumerateArray().ToDictionary(s => s.GetProperty("index").GetInt32(), s => s.GetProperty("reason").GetString());
        Assert.Equal("changed", skipped[0]);
        Assert.Equal("deleted", skipped[2]);
        Assert.Equal("invalid", skipped[3]);
        Assert.Equal("Elsewhere", Prop(answer.GetProperty("database"), "txt11111").GetProperty("name").GetString());
        Assert.Equal("Choice", Prop(answer.GetProperty("database"), "sel11111").GetProperty("name").GetString());
    }

    private static async Task SetNoteCellAsync(DatabaseHttpHarness h, string rowId, string text) =>
        Assert.NotNull(await h.Databases.UpdateRowAsync(rowId, row => row with { Values = new Dictionary<string, CellValue> { ["txt11111"] = new TextCell("text", text) } }));

    private static async Task<CellValue> NoteCellAsync(DatabaseHttpHarness h, string rowId) =>
        (await h.Databases.GetRowAsync(rowId))!.Values["txt11111"];

    /// <summary>
    /// The restore call the web makes for a type change. An undo sends its cells and then its type.
    /// </summary>
    private static string Retype(JsonElement previous, string from, string to, bool undo)
    {
        var cells = previous.GetProperty("cells")[0];
        var (expect, set) = undo ? ("after", "before") : ("before", "after");
        return $$$"""
            [
              {"kind":"cells","propertyId":"txt11111","type":"{{{to}}}","expect":{{{cells.GetProperty(expect).GetRawText()}}},"set":{{{cells.GetProperty(set).GetRawText()}}}},
              {"kind":"property","propertyId":"txt11111","expect":{"type":"{{{from}}}"},"set":{"type":"{{{to}}}"}}
            ]
            """;
    }

    [Fact]
    public async Task Undoing_a_type_change_puts_back_the_exact_text_and_a_redo_the_options()
    {
        await using var h = await SeedAsync();
        await SetNoteCellAsync(h, "r0", " Dune, Dune ");
        var previous = (await ReadAsync(await PutAsync(h, "/properties/txt11111", """{"set":{"type":"multi"}}"""))).GetProperty("previous");
        var converted = Assert.IsType<MultiCell>(await NoteCellAsync(h, "r0"));

        var undone = await ReadAsync(await RestoreAsync(h, Retype(previous, "multi", "text", undo: true)));

        Assert.Equal(2, undone.GetProperty("applied").GetArrayLength());
        Assert.Equal("text", Prop(undone.GetProperty("database"), "txt11111").GetProperty("type").GetString());
        Assert.Equal(new TextCell("text", " Dune, Dune "), await NoteCellAsync(h, "r0"));

        await ReadAsync(await RestoreAsync(h, Retype(previous, "text", "multi", undo: false)));
        Assert.Equal(CellValueCodec.Encode(converted), CellValueCodec.Encode(await NoteCellAsync(h, "r0")));
    }

    [Fact]
    public async Task Cells_go_back_when_the_property_already_has_its_old_type()
    {
        await using var h = await SeedAsync();
        await SetNoteCellAsync(h, "r0", "Dune, Emma");
        var previous = (await ReadAsync(await PutAsync(h, "/properties/txt11111", """{"set":{"type":"multi"}}"""))).GetProperty("previous");
        await ReadAsync(await RestoreAsync(h, """[{"kind":"property","propertyId":"txt11111","expect":{"type":"multi"},"set":{"type":"text"}}]"""));
        Assert.IsType<MultiCell>(await NoteCellAsync(h, "r0"));
        var cells = previous.GetProperty("cells")[0];

        await ReadAsync(await RestoreAsync(h, $$$"""[{"kind":"cells","propertyId":"txt11111","type":"text","expect":{{{cells.GetProperty("after").GetRawText()}}},"set":{{{cells.GetProperty("before").GetRawText()}}}}]"""));

        Assert.Equal(new TextCell("text", "Dune, Emma"), await NoteCellAsync(h, "r0"));
    }

    [Fact]
    public async Task A_cell_edited_after_the_type_change_keeps_the_edit_when_the_change_is_undone()
    {
        await using var h = await SeedAsync();
        await SetNoteCellAsync(h, "r0", "Dune");
        var previous = (await ReadAsync(await PutAsync(h, "/properties/txt11111", """{"set":{"type":"select"}}"""))).GetProperty("previous");
        var edited = new OptionCell("select", "other111");
        await h.Databases.UpdateRowAsync("r0", row => row with { Values = new Dictionary<string, CellValue> { ["txt11111"] = edited } });

        await ReadAsync(await RestoreAsync(h, Retype(previous, "select", "text", undo: true)));

        Assert.Equal(edited, await NoteCellAsync(h, "r0"));
    }

    [Theory]
    [InlineData("""{"kind":"cells","propertyId":"txt11111","type":"select","expect":{},"set":{}}""", "changed")]
    [InlineData("""{"kind":"cells","propertyId":"gone1111","type":"text","expect":{},"set":{}}""", "deleted")]
    [InlineData("""{"kind":"cells","propertyId":"txt11111","type":"text","expect":{},"set":{"r0":{"t":"text","v":"x"}}}""", "invalid")]
    [InlineData("""{"kind":"cells","propertyId":"txt11111","type":"text","expect":{"r0":{"t":"text","v":"kept"}},"set":{"r0":{"t":"ref","v":["n1"]}}}""", "invalid")]
    [InlineData("""{"kind":"cells","propertyId":"txt11111","type":"text","set":{}}""", "invalid")]
    public async Task Cells_that_cannot_be_put_back_are_skipped_with_the_reason(string change, string reason)
    {
        await using var h = await SeedAsync();
        await SetNoteCellAsync(h, "r0", "kept");

        var answer = await ReadAsync(await RestoreAsync(h, "[" + change + "]"));

        Assert.Equal(reason, Assert.Single(answer.GetProperty("skipped").EnumerateArray()).GetProperty("reason").GetString());
        Assert.Equal(new TextCell("text", "kept"), await NoteCellAsync(h, "r0"));
    }

    [Fact]
    public async Task Restoring_an_option_puts_back_its_fields_and_its_place_and_keeps_unknown_keys()
    {
        await using var h = await SeedAsync();
        await ReadAsync(await PutAsync(h, "/properties/sel11111/options/opt11111", """{"set":{"name":"Uno"},"clear":["color"]}"""));
        await ReadAsync(await PutAsync(h, "/properties/sel11111/options/opt33333/position", "{}"));

        var answer = await ReadAsync(await RestoreAsync(h, """
            [
              {"kind":"option","propertyId":"sel11111","optionId":"opt11111","expect":{"name":"Uno","color":null},"set":{"name":"One","color":"red"}},
              {"kind":"option","propertyId":"sel11111","optionId":"opt33333","expect":{"afterOptionId":null},"set":{"afterOptionId":"opt22222"}}
            ]
            """));

        Assert.Equal([0, 1], answer.GetProperty("applied").EnumerateArray().Select(i => i.GetInt32()));
        var database = answer.GetProperty("database");
        Assert.Equal(["opt11111", "opt22222", "opt33333"], OptionIds(database));
        var first = Prop(database, "sel11111").GetProperty("config").GetProperty("options")[0];
        Assert.Equal("One", first.GetProperty("name").GetString());
        Assert.Equal("red", first.GetProperty("color").GetString());
        Assert.True(first.GetProperty("future").GetBoolean());
        Assert.Equal("x", Prop(database, "sel11111").GetProperty("config").GetProperty("hold").GetString());
    }

    [Fact]
    public async Task A_removed_view_comes_back_at_its_index_and_an_added_one_goes()
    {
        await using var h = await SeedAsync();
        var added = await ReadAsync(await PostAsync(h, "/views", """{"name":"Board","layout":"board"}"""));
        var addedId = added.GetProperty("previous").GetProperty("addedViews")[0].GetString();
        var removed = await ReadAsync(await h.Client.DeleteAsync("/api/databases/db-1/views/vw111111"));
        var view = removed.GetProperty("previous").GetProperty("removedViews")[0].GetProperty("view").GetRawText();

        var changes = "[{\"kind\":\"view-insert\",\"view\":" + view + ",\"index\":0},{\"kind\":\"view-remove\",\"viewId\":\"" + addedId + "\",\"expect\":{\"name\":\"Board\"}}]";
        var answer = await ReadAsync(await RestoreAsync(h, changes));

        Assert.Equal([0, 1], answer.GetProperty("applied").EnumerateArray().Select(i => i.GetInt32()));
        Assert.Equal(["vw111111", "vw222222"], answer.GetProperty("database").GetProperty("views").EnumerateArray().Select(v => v.GetProperty("id").GetString()));
    }

    [Fact]
    public async Task The_last_view_is_never_removed_and_a_view_edit_restores_by_field()
    {
        await using var h = await SeedAsync();
        await h.Client.DeleteAsync("/api/databases/db-1/views/vw222222");

        var answer = await ReadAsync(await RestoreAsync(h, """
            [
              {"kind":"view-remove","viewId":"vw111111","expect":{"name":"Table"}},
              {"kind":"view","viewId":"vw111111","expect":{"name":"Table"},"set":{"name":"Main"},"clear":["visible"]}
            ]
            """));

        Assert.Equal([1], answer.GetProperty("applied").EnumerateArray().Select(i => i.GetInt32()));
        var view = answer.GetProperty("database").GetProperty("views")[0];
        Assert.Equal("Main", view.GetProperty("name").GetString());
        Assert.False(view.TryGetProperty("visible", out _));
    }

    [Fact]
    public async Task An_inline_title_restores_when_it_still_holds_the_expected_value()
    {
        await using var h = await SeedAsync(DatabaseNames.PlacementInline);
        await ReadAsync(await PutAsync(h, "/title", """{"title":"New title"}"""));

        var answer = await ReadAsync(await RestoreAsync(h, """[{"kind":"title","expect":"Other","set":"Old title"},{"kind":"title","expect":"New title","set":"Old title"}]"""));

        Assert.Equal([1], answer.GetProperty("applied").EnumerateArray().Select(i => i.GetInt32()));
        Assert.Equal("Old title", answer.GetProperty("database").GetProperty("title").GetString());
    }

    [Fact]
    public async Task A_value_that_no_longer_validates_is_skipped_and_a_malformed_body_is_refused()
    {
        await using var h = await SeedAsync();

        var answer = await ReadAsync(await RestoreAsync(h, """
            [
              {"kind":"property","propertyId":"txt11111","expect":{"type":"text"},"set":{"type":"title"}},
              {"kind":"property","propertyId":"title","expect":{"name":"Name"},"set":{"name":"X","description":"Y"}},
              {"kind":"option","propertyId":"sel11111","optionId":"opt11111","expect":{"name":"One"},"set":{"group":"sideways"}}
            ]
            """));

        Assert.Empty(answer.GetProperty("applied").EnumerateArray());
        Assert.All(answer.GetProperty("skipped").EnumerateArray(), s => Assert.Equal("invalid", s.GetProperty("reason").GetString()));
        await ReadAsync(await PostAsync(h, "/schema/restore", """{"changes":[1]}"""), HttpStatusCode.BadRequest);
        await ReadAsync(await h.Client.PostAsync("/api/databases/nope/schema/restore", Body("""{"changes":[]}""")), HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Undoing_a_soft_delete_of_an_option_that_had_no_deleted_key_leaves_it_readable()
    {
        await using var h = await SeedAsync();
        var deleted = await ReadAsync(await PutAsync(h, "/properties/sel11111/options/opt22222", """{"set":{"deleted":true}}"""));
        var fields = deleted.GetProperty("previous").GetProperty("options").EnumerateArray().Single().GetProperty("fields");
        Assert.Equal(JsonValueKind.Null, fields.GetProperty("deleted").ValueKind);

        var answer = await ReadAsync(await RestoreAsync(h, """[{"kind":"option","propertyId":"sel11111","optionId":"opt22222","expect":{"deleted":true},"set":{"deleted":null}}]"""));

        Assert.Equal([0], answer.GetProperty("applied").EnumerateArray().Select(i => i.GetInt32()));
        var option = Prop(answer.GetProperty("database"), "sel11111").GetProperty("config").GetProperty("options")[1];
        Assert.False(option.TryGetProperty("deleted", out _));
        await ReadAsync(await PutAsync(h, "/properties/sel11111/options/opt22222", """{"set":{"name":"Zwei"}}"""));
    }

    [Fact]
    public async Task Undoing_a_view_field_that_was_absent_removes_it_and_a_moved_option_goes_back_with_one_entry()
    {
        await using var h = await SeedAsync();
        await ReadAsync(await PutAsync(h, "/views/vw222222", """{"set":{"visible":["title"]}}"""));

        var views = await ReadAsync(await RestoreAsync(h, """[{"kind":"view","viewId":"vw222222","expect":{"visible":["title"]},"set":{"visible":null}}]"""));
        Assert.Equal([0], views.GetProperty("applied").EnumerateArray().Select(i => i.GetInt32()));
        Assert.False(views.GetProperty("database").GetProperty("views")[1].TryGetProperty("visible", out _));

        await ReadAsync(await PutAsync(h, "/properties/sel11111/options/opt33333/position", "{}"));
        var back = await ReadAsync(await RestoreAsync(h, """[{"kind":"option","propertyId":"sel11111","optionId":"opt33333","expect":{"afterOptionId":null},"set":{"afterOptionId":"opt22222"}}]"""));
        Assert.Equal(["opt11111", "opt22222", "opt33333"], OptionIds(back.GetProperty("database")));
    }

    [Fact]
    public async Task A_rename_is_undone_even_when_the_default_option_was_deleted_since()
    {
        await using var h = await SeedAsync();

        var answer = await ReadAsync(await RestoreAsync(h, """[{"kind":"property","propertyId":"sel11111","expect":{"name":"Pick"},"set":{"name":"Choice"}}]"""));

        Assert.Equal([0], answer.GetProperty("applied").EnumerateArray().Select(i => i.GetInt32()));
    }

    [Fact]
    public async Task The_first_name_of_an_unnamed_inline_database_is_undone()
    {
        await using var h = await SeedAsync(DatabaseNames.PlacementInline, title: string.Empty);
        var renamed = await ReadAsync(await PutAsync(h, "/title", """{"title":"New title"}"""));
        Assert.Equal(string.Empty, renamed.GetProperty("previous").GetProperty("title").GetString());

        var answer = await ReadAsync(await RestoreAsync(h, """[{"kind":"title","expect":"New title","set":""}]"""));

        Assert.Equal([0], answer.GetProperty("applied").EnumerateArray().Select(i => i.GetInt32()));
        Assert.Equal(string.Empty, answer.GetProperty("database").GetProperty("title").GetString());
    }

    [Fact]
    public async Task A_long_title_is_put_back()
    {
        var title = new string('a', 300);
        await using var h = await SeedAsync(DatabaseNames.PlacementInline, title: title);
        await ReadAsync(await PutAsync(h, "/title", """{"title":"New title"}"""));

        var answer = await ReadAsync(await RestoreAsync(h, $$"""[{"kind":"title","expect":"New title","set":"{{title}}"}]"""));

        Assert.Equal(title, answer.GetProperty("database").GetProperty("title").GetString());
    }

    [Fact]
    public async Task Renaming_the_name_column_is_undone()
    {
        await using var h = await SeedAsync();
        await ReadAsync(await PutAsync(h, "/properties/title", """{"set":{"name":"Book"}}"""));

        var answer = await ReadAsync(await RestoreAsync(h, """[{"kind":"property","propertyId":"title","expect":{"name":"Book"},"set":{"name":"Name"}}]"""));

        Assert.Equal([0], answer.GetProperty("applied").EnumerateArray().Select(i => i.GetInt32()));
        Assert.Equal("Name", Prop(answer.GetProperty("database"), "title").GetProperty("name").GetString());
    }

    [Fact]
    public async Task Renaming_a_property_of_a_newer_type_is_undone()
    {
        await using var h = await SeedAsync(properties: Properties.Replace("\"type\":\"number\"", "\"type\":\"hologram\"", StringComparison.Ordinal));
        await ReadAsync(await PutAsync(h, "/properties/num11111", """{"set":{"name":"Total"}}"""));

        var answer = await ReadAsync(await RestoreAsync(h, """[{"kind":"property","propertyId":"num11111","expect":{"name":"Total"},"set":{"name":"Count"}}]"""));

        Assert.Equal("Count", Prop(answer.GetProperty("database"), "num11111").GetProperty("name").GetString());
        var retyped = await ReadAsync(await RestoreAsync(h, """[{"kind":"property","propertyId":"num11111","expect":{"type":"hologram"},"set":{"format":"iso"}}]"""));
        Assert.Empty(retyped.GetProperty("applied").EnumerateArray());
    }

    [Fact]
    public async Task A_copied_property_is_reported_without_its_options()
    {
        await using var h = await SeedAsync();

        var copied = await ReadAsync(await PostAsync(h, "/properties/sel11111/duplicate", """{"name":"Copy"}"""));

        var previous = copied.GetProperty("previous");
        Assert.Single(previous.GetProperty("addedProperties").EnumerateArray());
        Assert.False(previous.TryGetProperty("addedOptions", out _));
    }

    [Fact]
    public async Task The_last_view_this_version_can_show_is_not_removed()
    {
        await using var h = await SeedAsync(views: Views.Replace("\"name\":\"All\",\"layout\":\"table\"", "\"name\":\"All\",\"layout\":\"gallery\"", StringComparison.Ordinal));

        var answer = await ReadAsync(await RestoreAsync(h, """[{"kind":"view-remove","viewId":"vw111111","expect":{"name":"Table"}}]"""));

        Assert.Equal("invalid", Assert.Single(answer.GetProperty("skipped").EnumerateArray()).GetProperty("reason").GetString());
        Assert.Equal(2, answer.GetProperty("database").GetProperty("views").GetArrayLength());
    }
}
