using System.Text.Json;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Databases.Export;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Notes.Markdown;
using Mnemo.Infrastructure.Services.Notes.Pdf;
using static Mnemo.Infrastructure.Tests.Databases.NoteStoreKit;

namespace Mnemo.Infrastructure.Tests.Databases;

public sealed class DatabaseExportTests
{
    private const string Properties = """
        [{"id":"title","name":"","type":"title"},
         {"id":"aaaaaaaa","name":"Status","type":"select","config":{"options":[{"id":"o1","name":"Open"},{"id":"o2","name":"Done"}]}},
         {"id":"bbbbbbbb","name":"Count","type":"number"},
         {"id":"cccccccc","name":"Gone","type":"text","deleted":true},
         {"id":"dddddddd","name":"","type":"check"},
         {"id":"eeeeeeee","name":"Tags","type":"multi","config":{"options":[{"id":"t1","name":"a, b"},{"id":"t2","name":"日本"}]}},
         {"id":"ffffffff","name":"Note","type":"text"}]
        """;

    private static DatabaseRecord Record(string visible, string placement = DatabaseNames.PlacementInline, string views = "") =>
        new(
            "db",
            "host",
            placement,
            "Tasks",
            DatabaseSchemaCodec.DecodeProperties(Properties),
            DatabaseSchemaCodec.DecodeViews(views.Length > 0 ? views : $$"""[{"id":"v1","layout":"board","order":"b","visible":{{visible}}},{"id":"v0","layout":"table","order":"a","visible":["ffffffff"]}]"""),
            default,
            default);

    private static DatabaseRow Row(string title, string values) =>
        new("n-" + title, "db", "a", CellValueCodec.DecodeValues(values), new DateTimeOffset(2026, 3, 2, 0, 0, 0, TimeSpan.Zero)) { Title = title };

    private static string Names(DatabaseProperty property) => property.Type == "title" ? "Name" : "Checkbox";

    [Fact]
    public void The_first_tab_decides_the_columns_and_the_title_comes_first()
    {
        // v0 sorts before v1 by order, so its list is used even though it is stored second.
        var properties = DatabaseTables.Exported(Record("""["bbbbbbbb","title"]"""));

        Assert.Equal(["title", "ffffffff"], properties.Select(p => p.Id));
    }

    [Fact]
    public void A_view_with_no_list_shows_every_live_property()
    {
        var properties = DatabaseTables.Exported(Record("null", views: """[{"id":"v1","layout":"table","order":"a"}]"""));

        Assert.Equal(["title", "aaaaaaaa", "bbbbbbbb", "dddddddd", "eeeeeeee", "ffffffff"], properties.Select(p => p.Id));
    }

    [Fact]
    public void Build_writes_the_text_form_and_names_unnamed_properties()
    {
        var record = Record("null", views: """[{"id":"v1","layout":"list","order":"a","visible":["dddddddd","aaaaaaaa"]}]""");
        var table = DatabaseTables.Build(record, [Row("One", """{"aaaaaaaa":{"t":"select","v":"o2"},"dddddddd":{"t":"check","v":true}}""")], Names);

        Assert.Equal("Tasks", table.Title);
        Assert.Equal(["Name", "Checkbox", "Status"], table.Header);
        Assert.Equal(["One", "true", "Done"], table.Rows[0]);
    }

    [Fact]
    public void A_page_database_has_no_title_of_its_own()
    {
        var table = DatabaseTables.Build(Record("null", DatabaseNames.PlacementPage), [], Names);

        Assert.Equal(string.Empty, table.Title);
    }

    [Fact]
    public void Markdown_writes_a_database_as_an_escaped_table_after_its_title()
    {
        var table = new DatabaseTable("Tasks", ["Name", "Note"], [["a*b*", "x | y\nz"], ["<b>", ""]]);
        var blocks = new List<Block>
        {
            new() { Type = BlockType.Text, Spans = [InlineSpan.Plain("Before")], Order = 0 },
            new() { Type = BlockType.Database, Payload = new DatabasePayload("db"), Order = 1 },
            new() { Type = BlockType.Text, Spans = [InlineSpan.Plain("After")], Order = 2 },
        };

        var markdown = NoteBlockMarkdownConverter.Serialize(DatabaseBlocks.Expand(blocks, new Dictionary<string, DatabaseTable> { ["db"] = table }));

        Assert.Equal(
            "Before\n\n**Tasks**\n\n| Name | Note |\n| --- | --- |\n| a\\*b\\* | x \\| y<br>z |\n| \\<b> |  |\n\nAfter",
            markdown.Replace("\r\n", "\n"));
        Assert.Equal(BlockType.Database, blocks[1].Type);
    }

    [Fact]
    public void A_database_with_no_table_writes_nothing()
    {
        var blocks = new List<Block> { new() { Type = BlockType.Database, Payload = new DatabasePayload("missing") } };

        Assert.Same(blocks, DatabaseBlocks.Expand(blocks, new Dictionary<string, DatabaseTable>()));
        Assert.Equal(string.Empty, NoteBlockMarkdownConverter.Serialize(blocks));
    }

    [Fact]
    public void A_database_inside_columns_is_replaced_too()
    {
        var column = new Block { Type = BlockType.ColumnGroup, Children = [new Block { Type = BlockType.Database, Payload = new DatabasePayload("db") }] };

        var expanded = DatabaseBlocks.Expand([column], new Dictionary<string, DatabaseTable> { ["db"] = new(string.Empty, ["Name"], [["x"]]) });

        Assert.Equal(BlockType.Table, Assert.Single(expanded[0].Children!).Type);
    }

    [Fact]
    public void Pdf_prints_the_table_with_a_bold_header()
    {
        var note = new Note
        {
            Title = "Page",
            Blocks = [new Block { Type = BlockType.Database, Payload = new DatabasePayload("db") }],
        };
        var options = new NotePdfExportOptions
        {
            DatabaseTables = new Dictionary<string, DatabaseTable> { ["db"] = new("Tasks", ["Name", "Count"], [["Milk", "2"]]) },
        };

        var typst = NoteTypstDocumentComposer.Compose(note, options);

        Assert.Contains("#table(", typst);
        Assert.Contains("#text(weight: 600)[Name]", typst);
        Assert.Contains("Milk", typst);
        Assert.Contains("Tasks", typst);
    }

    [Fact]
    public void Front_matter_is_json_compatible_yaml_with_quoted_keys()
    {
        var record = Record("null", views: """[{"id":"v1","layout":"table","order":"a"}]""");
        var row = Row("One", """{"aaaaaaaa":{"t":"select","v":"o1"},"bbbbbbbb":{"t":"number","v":2.5},"eeeeeeee":{"t":"multi","v":["t1","t2"]},"ffffffff":{"t":"text","v":"say \"hi\"\nnext"}}""");

        var yaml = DatabaseFrontMatter.Write(record, row, Names);

        var lines = yaml.Split('\n', StringSplitOptions.RemoveEmptyEntries);
        Assert.Equal("---", lines[0]);
        Assert.Equal("---", lines[^1]);
        var parsed = lines[1..^1].Select(ParseLine).ToDictionary(pair => pair.Key, pair => pair.Value);
        Assert.Equal(["Status", "Count", "Checkbox", "Tags", "Note"], parsed.Keys);
        Assert.Equal("Open", parsed["Status"].GetString());
        Assert.Equal(2.5, parsed["Count"].GetDouble());
        Assert.False(parsed["Checkbox"].GetBoolean());
        Assert.Equal(["a, b", "日本"], parsed["Tags"].EnumerateArray().Select(e => e.GetString()));
        Assert.Equal("say \"hi\"\nnext", parsed["Note"].GetString());
        Assert.Contains("日本", yaml);
    }

    /// <summary>
    /// Each line is a quoted key, a colon and a JSON value. JSON is a subset of YAML 1.2, so a line that reads as JSON
    /// here reads the same in a YAML parser.
    /// </summary>
    private static KeyValuePair<string, JsonElement> ParseLine(string line)
    {
        using var key = JsonDocument.Parse(line[..(line.IndexOf("\": ", StringComparison.Ordinal) + 1)]);
        using var value = JsonDocument.Parse(line[(line.IndexOf("\": ", StringComparison.Ordinal) + 3)..]);
        return new(key.RootElement.GetString()!, value.RootElement.Clone());
    }

    [Fact]
    public void Duplicate_and_empty_names_get_distinct_keys()
    {
        const string properties = """[{"id":"title","type":"title"},{"id":"a1","name":"X","type":"text"},{"id":"a2","name":"X","type":"text"}]""";
        var record = new DatabaseRecord("db", "host", "inline", "T", DatabaseSchemaCodec.DecodeProperties(properties), DatabaseSchemaCodec.DecodeViews("""[{"id":"v","order":"a"}]"""), default, default);

        var yaml = DatabaseFrontMatter.Write(record, Row("r", "{}"), Names);

        Assert.Equal("---\n\"X\": \"\"\n\"X 2\": \"\"\n---\n", yaml);
    }

    [Theory]
    [InlineData("---\n\"Status\": \"Open\"\ntags:\n  - a\n---\n# Body", "# Body")]
    [InlineData("﻿---\r\ntitle: x\r\ntags: [a]\r\n---\r\nBody", "Body")]
    [InlineData("---\nSummary: this week we shipped two fixes\n---\nBody", "---\nSummary: this week we shipped two fixes\n---\nBody")]
    [InlineData("---\nOne note: here\nAnother line: there\n---\nBody", "---\nOne note: here\nAnother line: there\n---\nBody")]
    [InlineData("---\nNot front matter at all\n---\nBody", "---\nNot front matter at all\n---\nBody")]
    [InlineData("---\n\nBody without a close", "---\n\nBody without a close")]
    [InlineData("Plain", "Plain")]
    public void Markdown_import_strips_front_matter(string markdown, string expected)
    {
        Assert.Equal(expected, MarkdownFrontMatter.Strip(markdown));
    }

    [Fact]
    public async Task ForBlocksAsync_reads_the_rows_of_each_named_database()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, NewRows(3))).IsSuccess);
        var blocks = new List<Block>
        {
            new() { Type = BlockType.Database, Payload = new DatabasePayload("db-1") },
            new() { Type = BlockType.Database, Payload = new DatabasePayload("missing") },
        };

        var tables = await DatabaseTables.ForBlocksAsync(kit.Databases, blocks, DatabaseTables.DefaultNames(null));

        var table = Assert.Single(tables).Value;
        Assert.Equal(["Name", "Status"], table.Header);
        Assert.Equal(["Row 0", "Row 1", "Row 2"], table.Rows.Select(r => r[0]));
    }

    [Fact]
    public async Task ForBlocksAsync_keeps_the_first_rows_and_says_so_when_given_a_limit()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, NewRows(3))).IsSuccess);
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-2"), null, NewRows(2, "other"))).IsSuccess);
        var blocks = new List<Block>
        {
            new() { Type = BlockType.Database, Payload = new DatabasePayload("db-1"), Order = 0 },
            new() { Type = BlockType.Database, Payload = new DatabasePayload("db-2"), Order = 1 },
        };

        var tables = await DatabaseTables.ForBlocksAsync(
            kit.Databases, blocks, DatabaseTables.DefaultNames(null), maxRows: 2, cutNote: (shown, total) => $"{shown} of {total}");

        Assert.Equal(["Row 0", "Row 1"], tables["db-1"].Rows.Select(r => r[0]));
        Assert.Equal("2 of 3", tables["db-1"].Note);
        Assert.Null(tables["db-2"].Note);
        var markdown = NoteBlockMarkdownConverter.Serialize(DatabaseBlocks.Expand(blocks, tables)).Replace("\r\n", "\n");
        Assert.Single(markdown.Split('\n'), line => line == "2 of 3");
    }

    [Fact]
    public async Task ForBlocksAsync_prints_the_rows_and_columns_the_app_shows_in_its_order()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host"));
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, NewRows(4))).IsSuccess);
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-2"), null, NewRows(2, "other"))).IsSuccess);
        var blocks = new List<Block>
        {
            new() { Type = BlockType.Database, Payload = new DatabasePayload("db-1"), Order = 0 },
            new() { Type = BlockType.Database, Payload = new DatabasePayload("db-2"), Order = 1 },
        };
        var shown = new Dictionary<string, DatabaseShown>
        {
            ["db-1"] = new(["row-3", "gone", "row-1", "row-3"], ["title"]),
            ["db-2"] = new(["other-1"], ["unknown"]),
        };

        var tables = await DatabaseTables.ForBlocksAsync(
            kit.Databases, blocks, DatabaseTables.DefaultNames(null), maxRows: 1, cutNote: (kept, total) => $"{kept} of {total}", shown: shown);

        Assert.Equal(["Name"], tables["db-1"].Header);
        Assert.Equal(["Row 3"], tables["db-1"].Rows.Select(r => r[0]));
        Assert.Equal("1 of 2", tables["db-1"].Note);
        Assert.Equal(["Name", "Status"], tables["db-2"].Header);
        Assert.Equal(["Row 1"], tables["db-2"].Rows.Select(r => r[0]));
        Assert.Null(tables["db-2"].Note);
    }
}
