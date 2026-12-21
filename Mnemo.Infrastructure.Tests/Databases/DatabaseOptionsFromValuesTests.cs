using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using static Mnemo.Infrastructure.Tests.Databases.NoteStoreKit;

namespace Mnemo.Infrastructure.Tests.Databases;

/// <summary>
/// The property settings readers (<see cref="PropertySettings"/>), the plan that turns text, number and
/// date cells into options (<see cref="OptionsFromValues"/>) and the store call that writes it with the record.
/// </summary>
public sealed class DatabaseOptionsFromValuesTests
{
    private const int MaxName = 200;

    private static DatabaseProperty Property(string type, params SelectOption[] options) =>
        new("prop1111") { Name = "P", Type = type, Config = new PropertyConfig { Options = [.. options.Select(Element<SelectOption>.Of)] } };

    private static DatabaseRow Row(string id, CellValue? cell) =>
        new(id, "db-1", id, cell is null ? new Dictionary<string, CellValue>() : new Dictionary<string, CellValue> { ["prop1111"] = cell }, default);

    private static void AssertMulti(string[] expected, CellValue? actual) =>
        Assert.Equal(expected, Assert.IsType<MultiCell>(actual).OptionIds);

    private static Func<string> Ids()
    {
        var next = 0;
        return () => $"new{++next:D5}";
    }

    private static TextCell Text(string value) => new("text", value);

    private static SelectOption[] OptionsOf(OptionsFromValues.Plan plan) => [.. plan.Options.Select(e => e.Item!)];

    // ---- Settings readers --------------------------------------------------------------------------

    [Theory]
    [InlineData("number", "plain", true)]
    [InlineData("number", "separators", true)]
    [InlineData("number", "percent", true)]
    [InlineData("number", "iso", false)]
    [InlineData("number", "bogus", false)]
    [InlineData("number", "", false)]
    [InlineData("number", null, false)]
    [InlineData("date", "medium", true)]
    [InlineData("date", "iso", true)]
    [InlineData("date", "percent", false)]
    [InlineData("text", "plain", false)]
    [InlineData("select", "medium", false)]
    [InlineData(null, "plain", false)]
    public void A_format_is_known_only_in_its_own_types_vocabulary(string? type, string? format, bool known)
    {
        Assert.Equal(known, PropertySettings.IsKnownFormat(type, format));
        Assert.Equal(known ? format : null, PropertySettings.ReadFormat(type, format));
    }

    [Fact]
    public void The_codec_stores_a_format_it_does_not_know_and_writes_it_back()
    {
        const string json = """[{"id":"num11111","type":"number","config":{"format":"future","decimals":9}}]""";

        var property = DatabaseSchemaCodec.DecodeProperties(json)[0].Item!;

        Assert.Equal("future", property.Config!.Format);
        Assert.Null(PropertySettings.ReadFormat(property.Type, property.Config.Format));
        var again = DatabaseSchemaCodec.DecodeProperties(DatabaseSchemaCodec.EncodeProperties([Element<DatabaseProperty>.Of(property)]))[0].Item!;
        Assert.Equal("future", again.Config!.Format);
        Assert.Equal(9, again.Config.Decimals);
    }

    [Fact]
    public void A_status_default_is_the_stored_default_then_the_first_live_todo_option()
    {
        var todo1 = new SelectOption("todo0001") { Name = "A", Group = "todo", Deleted = true };
        var done = new SelectOption("done0001") { Name = "B", Group = "done" };
        var todo2 = new SelectOption("todo0002") { Name = "C", Group = "todo" };
        var todo3 = new SelectOption("todo0003") { Name = "D", Group = "todo" };

        var bare = Property("status", todo1, done, todo2, todo3);
        Assert.Equal("todo0002", PropertySettings.StatusDefaultOptionId(bare));

        var chosen = bare with { Config = bare.Config! with { Default = "done0001" } };
        Assert.Equal("done0001", PropertySettings.StatusDefaultOptionId(chosen));

        var gone = bare with { Config = bare.Config! with { Default = "todo0001" } };
        Assert.Equal("todo0002", PropertySettings.StatusDefaultOptionId(gone));

        var missing = bare with { Config = bare.Config! with { Default = "nope" } };
        Assert.Equal("todo0002", PropertySettings.StatusDefaultOptionId(missing));

        Assert.Null(PropertySettings.StatusDefaultOptionId(Property("status", done)));
        Assert.Null(PropertySettings.StatusDefaultOptionId(Property("status")));
        Assert.Null(PropertySettings.StatusDefaultOptionId(bare with { Deleted = true }));
        Assert.Null(PropertySettings.StatusDefaultOptionId(bare with { Type = "select" }));
        Assert.Null(PropertySettings.StatusDefaultOptionId(new DatabaseProperty("p") { Type = "status" }));
    }

    // ---- The plan ----------------------------------------------------------------------------------

    [Fact]
    public void Each_distinct_trimmed_text_becomes_one_option_in_row_order()
    {
        var rows = new[] { Row("a", Text("Red")), Row("b", Text(" Blue\t")), Row("c", Text("Red")), Row("d", null), Row("e", Text(" ")) };

        var plan = OptionsFromValues.Make(Property("text"), "select", rows, MaxName, Ids());

        var options = OptionsOf(plan);
        Assert.Equal(["Red", "Blue"], options.Select(o => o.Name));
        Assert.Equal(["new00001", "new00002"], options.Select(o => o.Id));
        Assert.All(options, o => Assert.Null(o.Color));
        Assert.All(options, o => Assert.Null(o.Group));
        Assert.Equal(new OptionCell("select", "new00002"), plan.Rewrite(rows[1].Values)!["prop1111"]);
        Assert.Null(plan.Rewrite(rows[3].Values));
        Assert.Null(plan.Rewrite(rows[4].Values));
    }

    [Theory]
    [InlineData("text")]
    [InlineData("url")]
    [InlineData("email")]
    [InlineData("phone")]
    public void Every_text_tag_is_read(string tag)
    {
        var plan = OptionsFromValues.Make(Property(tag), "select", [Row("a", new TextCell(tag, "x"))], MaxName, Ids());

        Assert.Equal(["x"], OptionsOf(plan).Select(o => o.Name));
        Assert.IsType<OptionCell>(plan.Rewrite(new Dictionary<string, CellValue> { ["prop1111"] = new TextCell(tag, "x") })!["prop1111"]);
    }

    [Fact]
    public void A_name_at_the_limit_is_kept_and_one_over_it_leaves_the_cell_as_text()
    {
        var atLimit = new string('a', MaxName);
        var over = new string('b', MaxName + 1);
        var rows = new[] { Row("a", Text(atLimit)), Row("b", Text(over)) };

        var plan = OptionsFromValues.Make(Property("text"), "select", rows, MaxName, Ids());

        Assert.Equal([atLimit], OptionsOf(plan).Select(o => o.Name));
        Assert.NotNull(plan.Rewrite(rows[0].Values));
        Assert.Null(plan.Rewrite(rows[1].Values));
    }

    [Fact]
    public void An_existing_live_option_is_reused_by_exact_name_and_a_deleted_or_differently_cased_one_is_not()
    {
        var property = Property(
            "select",
            new SelectOption("old00001") { Name = "Red" },
            new SelectOption("old00002") { Name = "Blue", Deleted = true },
            new SelectOption("old00003") { Name = "green" });
        var rows = new[] { Row("a", Text("Red")), Row("b", Text("Blue")), Row("c", Text("Green")) };

        var plan = OptionsFromValues.Make(property, "select", rows, MaxName, Ids());

        Assert.Equal(["Red", "Blue", "green", "Blue", "Green"], OptionsOf(plan).Select(o => o.Name));
        Assert.Equal(new OptionCell("select", "old00001"), plan.Rewrite(rows[0].Values)!["prop1111"]);
        Assert.Equal(new OptionCell("select", "new00001"), plan.Rewrite(rows[1].Values)!["prop1111"]);
        Assert.Equal(new OptionCell("select", "new00002"), plan.Rewrite(rows[2].Values)!["prop1111"]);
    }

    [Fact]
    public void An_option_or_checkbox_cell_is_left_alone()
    {
        var property = Property("select", new SelectOption("old00001") { Name = "Red" });
        var cells = new CellValue[] { new OptionCell("select", "old00001"), new MultiCell(["old00001"]), new CheckCell(true) };
        var rows = cells.Select((cell, i) => Row($"r{i}", cell)).ToArray();

        var plan = OptionsFromValues.Make(property, "multi", rows, MaxName, Ids());

        Assert.Single(plan.Options);
        Assert.All(rows, row => Assert.Null(plan.Rewrite(row.Values)));
    }

    [Theory]
    [InlineData("select")]
    [InlineData("multi")]
    [InlineData("status")]
    public void Number_and_date_cells_become_options_named_by_their_text(string toType)
    {
        var property = Property("number");
        var rows = new[]
        {
            Row("r1", new NumberCell(1250.5)),
            Row("r2", new DateCell(new DateValue("2026-12-05", null, null))),
            Row("r3", new NumberCell(1250.5)),
            Row("r4", new DateCell(new DateValue("2026-12-05T09:30", null, null))),
        };

        var plan = OptionsFromValues.Make(property, toType, rows, MaxName, Ids());

        Assert.Equal(["1250.5", "2026-12-05", "2026-12-05T09:30"], OptionsOf(plan).Select(o => o.Name));
        string[][] expected = [["new00001"], ["new00002"], ["new00001"], ["new00003"]];
        for (var i = 0; i < rows.Length; i++)
        {
            var cell = plan.Rewrite(rows[i].Values)![property.Id];
            if (toType == "multi")
                AssertMulti(expected[i], cell);
            else
                Assert.Equal(new OptionCell(toType, expected[i][0]), cell);
        }
    }

    [Theory]
    [InlineData("2026-12-05", "2026-12-07", null)]
    [InlineData("2026-12-05T09:30", null, "Europe/Oslo")]
    public void A_date_a_name_cannot_hold_whole_stays_as_it_is(string start, string? end, string? zone)
    {
        var property = Property("date");
        var row = Row("r1", new DateCell(new DateValue(start, end, zone)));

        var plan = OptionsFromValues.Make(property, "select", [row], MaxName, Ids());

        Assert.Empty(plan.Options);
        Assert.Null(plan.Rewrite(row.Values));
    }

    [Fact]
    public void A_number_changed_to_select_and_back_reads_the_same_number()
    {
        var property = Property("number");
        var rows = new[] { Row("r1", new NumberCell(-3.25)) };

        var plan = OptionsFromValues.Make(property, "select", rows, MaxName, Ids());
        var option = plan.Rewrite(rows[0].Values)![property.Id];

        Assert.Equal(new NumberCell(-3.25), CellConversion.Convert(option, "number", plan.Options));
    }

    [Fact]
    public void Multi_splits_on_comma_space_trims_drops_empties_and_removes_repeats()
    {
        var rows = new[] { Row("a", Text("x, y, x")), Row("b", Text("y,  z , , w")), Row("c", Text(", ")), Row("d", Text("p,q")) };

        var plan = OptionsFromValues.Make(Property("text"), "multi", rows, MaxName, Ids());

        Assert.Equal(["x", "y", "z", "w", "p,q"], OptionsOf(plan).Select(o => o.Name));
        AssertMulti(["new00001", "new00002"], plan.Rewrite(rows[0].Values)!["prop1111"]);
        AssertMulti(["new00002", "new00003", "new00004"], plan.Rewrite(rows[1].Values)!["prop1111"]);
        Assert.Null(plan.Rewrite(rows[2].Values));
        AssertMulti(["new00005"], plan.Rewrite(rows[3].Values)!["prop1111"]);
    }

    [Fact]
    public void A_multi_cell_with_a_name_over_the_limit_stays_text_whole_and_makes_no_options()
    {
        var rows = new[] { Row("a", Text("ok, " + new string('z', MaxName + 1))) };

        var plan = OptionsFromValues.Make(Property("text"), "multi", rows, MaxName, Ids());

        Assert.Empty(plan.Options);
        Assert.Null(plan.Rewrite(rows[0].Values));
    }

    [Fact]
    public void Status_gives_new_options_and_ungrouped_existing_ones_the_todo_group_and_keeps_other_groups()
    {
        var property = Property(
            "select",
            new SelectOption("old00001") { Name = "Bare" },
            new SelectOption("old00002") { Name = "Kept", Group = "done" });
        var rows = new[] { Row("a", Text("Fresh")) };

        var plan = OptionsFromValues.Make(property, "status", rows, MaxName, Ids());

        Assert.Equal(["todo", "done", "todo"], OptionsOf(plan).Select(o => o.Group));
        Assert.Equal(new OptionCell("status", "new00001"), plan.Rewrite(rows[0].Values)!["prop1111"]);
    }

    [Fact]
    public void The_rewrite_keeps_every_other_cell_and_raw_options_in_place()
    {
        var raw = System.Text.Json.JsonDocument.Parse("""{"id":"raw00001","name":5}""").RootElement;
        var property = new DatabaseProperty("prop1111")
        {
            Type = "text",
            Config = new PropertyConfig { Options = [Element<SelectOption>.Unreadable(raw)] },
        };
        var values = new Dictionary<string, CellValue> { ["prop1111"] = Text("a"), ["other111"] = new NumberCell(1) };

        var plan = OptionsFromValues.Make(property, "select", [new DatabaseRow("r", "db-1", "r", values, default)], MaxName, Ids());

        Assert.True(plan.Options[0].IsRaw);
        Assert.Equal(2, plan.Options.Count);
        var rewritten = plan.Rewrite(values)!;
        Assert.Equal(new NumberCell(1), rewritten["other111"]);
        Assert.IsType<OptionCell>(rewritten["prop1111"]);
        Assert.IsType<TextCell>(values["prop1111"]);
    }

    // ---- The store call ----------------------------------------------------------------------------

    [Fact]
    public async Task Updating_from_rows_hands_over_every_row_in_order_and_writes_record_and_cells_together()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        var rows = NewRows(3);
        rows[2] = rows[2] with { Values = new Dictionary<string, CellValue> { ["k3m9x2ab"] = new TextCell("text", "late") } };
        rows[0] = rows[0] with { Values = new Dictionary<string, CellValue> { ["k3m9x2ab"] = new TextCell("text", "early") } };
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, rows)).IsSuccess);
        var created = kit.Time.GetUtcNow();
        kit.Time.Advance(TimeSpan.FromHours(1));
        IReadOnlyList<string>? seen = null;

        var updated = await kit.Databases.UpdateFromRowsAsync("db-1", (record, all) =>
        {
            seen = [.. all.Select(r => r.NoteId)];
            return new DatabaseRowsChange(
                record with { Title = "Renamed" },
                row => row.Values.TryGetValue("k3m9x2ab", out var cell) ? new Dictionary<string, CellValue> { ["k3m9x2ab"] = new TextCell("text", ((TextCell)cell).Value.ToUpperInvariant()) } : null);
        });

        Assert.Equal(["row-0", "row-1", "row-2"], seen);
        Assert.Equal("Renamed", updated!.Title);
        Assert.Equal(new TextCell("text", "EARLY"), (await kit.Databases.GetRowAsync("row-0"))!.Values["k3m9x2ab"]);
        Assert.Equal(new TextCell("text", "LATE"), (await kit.Databases.GetRowAsync("row-2"))!.Values["k3m9x2ab"]);
        Assert.All(await kit.Databases.ListRowsAsync("db-1"), row => Assert.Equal(created, row.UpdatedAt));
    }

    [Fact]
    public async Task Updating_from_rows_changes_nothing_when_declined_and_returns_null_for_a_missing_database()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        var rows = NewRows(1);
        rows[0] = rows[0] with { Values = new Dictionary<string, CellValue> { ["k3m9x2ab"] = new TextCell("text", "x") } };
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, rows)).IsSuccess);
        var calls = 0;

        var declined = await kit.Databases.UpdateFromRowsAsync("db-1", (_, _) => null);
        var noRecord = await kit.Databases.UpdateFromRowsAsync("db-1", (_, _) => new DatabaseRowsChange(null, _ => { calls++; return new Dictionary<string, CellValue>(); }));
        var missing = await kit.Databases.UpdateFromRowsAsync("nope", (_, _) => { calls++; return null; });

        Assert.NotNull(declined);
        Assert.NotNull(noRecord);
        Assert.Null(missing);
        Assert.Equal(0, calls);
        Assert.Equal(new TextCell("text", "x"), (await kit.Databases.GetRowAsync("row-0"))!.Values["k3m9x2ab"]);
    }

    [Fact]
    public async Task A_failing_row_callback_in_updating_from_rows_rolls_the_record_back()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        var rows = NewRows(1);
        rows[0] = rows[0] with { Values = new Dictionary<string, CellValue> { ["k3m9x2ab"] = new TextCell("text", "x") } };
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, rows)).IsSuccess);

        await Assert.ThrowsAsync<InvalidOperationException>(() => kit.Databases.UpdateFromRowsAsync(
            "db-1",
            (record, _) => new DatabaseRowsChange(record with { Title = "Renamed" }, _ => throw new InvalidOperationException("boom"))));

        Assert.Equal("Tasks", (await kit.Databases.GetAsync("db-1"))!.Title);
    }
}
