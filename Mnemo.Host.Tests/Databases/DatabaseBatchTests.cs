using System.Diagnostics;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Trash;
using Mnemo.Infrastructure.Services.Notes.Trash;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Databases.Model;
using Xunit;
using Xunit.Abstractions;

namespace Mnemo.Host.Tests.Databases;

/// <summary>
/// <c>POST /api/databases/{id}/cells/batch</c> and the single row cell route over a real store: the
/// unguarded and guarded rules, the answer's previous values and skips, new rows and options, titles, the
/// notices, the limits and a timed run at the row cap.
/// </summary>
public sealed class DatabaseBatchTests(ITestOutputHelper output)
{
    private const string Properties =
        """
        [
          {"id":"title","name":"Name","type":"title","config":{}},
          {"id":"txt11111","name":"Notes","type":"text","config":{}},
          {"id":"num11111","name":"Count","type":"number","config":{}},
          {"id":"chk11111","name":"Done","type":"check","config":{}},
          {"id":"sel11111","name":"Pick","type":"select","config":{"options":[{"id":"optA1111","name":"Alpha","color":"blue"},{"id":"optB1111","name":"Beta","deleted":true}]}},
          {"id":"oth11111","name":"Other","type":"select","config":{"options":[{"id":"optX1111","name":"Xray"}]}},
          {"id":"mul11111","name":"Tags","type":"multi","config":{"options":[{"id":"tagA1111","name":"One"},{"id":"tagB1111","name":"Two","deleted":true}]}},
          {"id":"sta11111","name":"State","type":"status","config":{"options":[{"id":"stoD1111","name":"Todo","group":"todo"},{"id":"stoE1111","name":"Done","group":"done"}]}},
          {"id":"old11111","name":"Old","type":"text","config":{},"deleted":true},
          {"id":"cre11111","name":"Created","type":"created","config":{}},
          {"id":"tx211111","name":"T2","type":"text","config":{}},
          {"id":"tx311111","name":"T3","type":"text","config":{}},
          {"id":"tx411111","name":"T4","type":"text","config":{}},
          {"id":"tx511111","name":"T5","type":"text","config":{}},
          {"id":"tx611111","name":"T6","type":"text","config":{}},
          {"id":"tx711111","name":"T7","type":"text","config":{}}
        ]
        """;

    private const string Views = """[{"id":"p8w2n5qr","name":"Table","layout":"table","order":"i","filters":[],"sorts":[],"group":null,"visible":["title"],"widths":{},"openIn":"peek","ownerBlockId":null}]""";

    private static Block DatabaseBlock(string id) => new()
    {
        Type = BlockType.Database,
        Payload = new DatabasePayload(id),
        Spans = [InlineSpan.Plain(string.Empty)],
    };

    private static async Task<DatabaseHttpHarness> SeedAsync(int rows = 3, bool realTrash = false)
    {
        var h = new DatabaseHttpHarness(realTrash: realTrash);
        await h.StartAsync();
        var record = new DatabaseRecord(
            "db-1",
            "host",
            DatabaseNames.PlacementPage,
            string.Empty,
            DatabaseSchemaCodec.DecodeProperties(Properties),
            DatabaseSchemaCodec.DecodeViews(Views),
            default,
            default);
        var created = await h.Databases.CreateAsync(
            record,
            new Note { NoteId = "host", Title = "Page", Blocks = [DatabaseBlock("db-1")] },
            [.. Enumerable.Range(0, rows).Select(i => new NewRow(new Note { NoteId = $"r{i}", Title = $"Row {i}" }))]);
        Assert.True(created.IsSuccess, created.ErrorMessage);
        return h;
    }

    private static Task<HttpResponseMessage> PostAsync(DatabaseHttpHarness h, string json) =>
        h.Client.PostAsync("/api/databases/db-1/cells/batch", new StringContent(json, Encoding.UTF8, "application/json"));

    private static async Task<JsonElement> ReadAsync(HttpResponseMessage response, HttpStatusCode expected = HttpStatusCode.OK)
    {
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == expected, $"{(int)response.StatusCode}: {text}");
        using var document = JsonDocument.Parse(text);
        return document.RootElement.Clone();
    }

    private static async Task<JsonElement> OkAsync(DatabaseHttpHarness h, string json) => await ReadAsync(await PostAsync(h, json));

    private static async Task AssertErrorAsync(HttpResponseMessage response, string code, HttpStatusCode status = HttpStatusCode.BadRequest)
    {
        var body = await ReadAsync(response, status);
        Assert.Equal(code, body.GetProperty("error").GetString());
    }

    private static string Text(string value) => $$$$"""{"t":"text","v":{{{{JsonSerializer.Serialize(value)}}}}}""";

    private static async Task<DatabaseRow> RowAsync(DatabaseHttpHarness h, string noteId) =>
        (await h.Databases.GetRowAsync(noteId))!;

    private static string Encoded(DatabaseRow row, string propertyId) =>
        row.Values.TryGetValue(propertyId, out var cell) ? CellValueCodec.Encode(cell) : "none";

    // ---- Unguarded ---------------------------------------------------------------------------------

    [Fact]
    public async Task AnUnguardedBatchWritesCellsAndAnswersWithTheRowsAndWhatTheyHeld()
    {
        await using var h = await SeedAsync();
        await h.Databases.UpdateRowAsync("r0", row => row with { Values = new Dictionary<string, CellValue> { ["txt11111"] = new TextCell("text", "old") } });
        var before = (await RowAsync(h, "r0")).UpdatedAt;

        var body = await OkAsync(h, $$$$"""
            {"writes":[
              {"noteId":"r0","set":{"txt11111":{{{{Text("new")}}}},"num11111":{"t":"number","v":7}}},
              {"noteId":"r1","set":{"txt11111":{{{{Text("two")}}}}}}
            ]}
            """);

        Assert.Equal(2, body.GetProperty("rows").GetArrayLength());
        Assert.Equal(0, body.GetProperty("skipped").GetArrayLength());
        var previous = body.GetProperty("previous").EnumerateArray().ToList();
        Assert.Equal(3, previous.Count);
        var oldText = previous.Single(p => p.GetProperty("noteId").GetString() == "r0" && p.GetProperty("propertyId").GetString() == "txt11111");
        Assert.Equal("old", oldText.GetProperty("value").GetProperty("v").GetString());
        Assert.Equal(JsonValueKind.Null, previous.Single(p => p.GetProperty("noteId").GetString() == "r1").GetProperty("value").ValueKind);

        var r0 = await RowAsync(h, "r0");
        Assert.Equal("""{"t":"text","v":"new"}""", Encoded(r0, "txt11111"));
        Assert.Equal("""{"t":"number","v":7}""", Encoded(r0, "num11111"));
        Assert.True(r0.UpdatedAt > before);
    }

    [Fact]
    public async Task AnUnguardedBatchIsRefusedWholeAndWritesNothingForEachInvalidItem()
    {
        await using var h = await SeedAsync();
        var good = $$$$"""{"noteId":"r0","set":{"txt11111":{{{{Text("kept out")}}}}}}""";
        var cases = new (string Item, string Code)[]
        {
            ("""{"noteId":"r1","set":{"nope1111":{"t":"text","v":"x"}}}""", "unknown_property"),
            ("""{"noteId":"r1","set":{"old11111":{"t":"text","v":"x"}}}""", "unknown_property"),
            ("""{"noteId":"r1","set":{"title":{"t":"text","v":"x"}}}""", "database_cell_readonly"),
            ("""{"noteId":"r1","set":{"num11111":{"t":"text","v":"x"}}}""", "database_cell_type"),
            ("""{"noteId":"r1","set":{"sel11111":{"t":"select","v":"optX1111"}}}""", "database_option_unknown"),
            ("""{"noteId":"r1","set":{"mul11111":{"t":"multi","v":["tagA1111","nope"]}}}""", "database_option_unknown"),
            ("""{"noteId":"r1","set":{"sta11111":{"t":"status","v":"","optionName":"Nowhere"}}}""", "database_option_unknown"),
            ("""{"noteId":"r1","clear":["nope1111"]}""", "unknown_property"),
        };

        foreach (var (item, code) in cases)
        {
            await AssertErrorAsync(await PostAsync(h, $$$$"""{"writes":[{{{{good}}}},{{{{item}}}}]}"""), code);
            Assert.Equal("none", Encoded(await RowAsync(h, "r0"), "txt11111"));
        }
    }

    [Fact]
    public async Task AnOptionIdOfAnotherPropertyIsRefusedAndADeletedOptionIsAccepted()
    {
        await using var h = await SeedAsync();

        await AssertErrorAsync(
            await PostAsync(h, """{"writes":[{"noteId":"r0","set":{"oth11111":{"t":"select","v":"optA1111"}}}]}"""),
            "database_option_unknown");
        await OkAsync(h, """{"writes":[{"noteId":"r0","set":{"sel11111":{"t":"select","v":"optB1111"},"mul11111":{"t":"multi","v":["tagB1111","tagA1111"]}}}]}""");

        var row = await RowAsync(h, "r0");
        Assert.Equal("""{"t":"select","v":"optB1111"}""", Encoded(row, "sel11111"));
        Assert.Equal("""{"t":"multi","v":["tagB1111","tagA1111"]}""", Encoded(row, "mul11111"));
    }

    [Fact]
    public async Task ARowOutsideTheDatabaseOrInTheTrashIsSkippedInBothModes()
    {
        await using var h = await SeedAsync(realTrash: true);
        await h.Trash.DeleteAsync([new TrashDeleteRequest(NoteTrashSource.TrashKind, "r1")]);

        var body = await OkAsync(h, $$$$"""
            {"writes":[
              {"noteId":"r0","set":{"txt11111":{{{{Text("a")}}}}}},
              {"noteId":"r1","set":{"txt11111":{{{{Text("b")}}}}}},
              {"noteId":"ghost","set":{"txt11111":{{{{Text("c")}}}}}}
            ]}
            """);

        var skipped = body.GetProperty("skipped").EnumerateArray().ToDictionary(s => s.GetProperty("noteId").GetString()!, s => s.GetProperty("reason").GetString());
        Assert.Equal("held", skipped["r1"]);
        Assert.Equal("missing", skipped["ghost"]);
        Assert.Equal("none", Encoded(await RowAsync(h, "r1"), "txt11111"));
    }

    [Fact]
    public async Task ARefOrRawCellThatIsStoredIsSkippedAndTheRestApplies()
    {
        await using var h = await SeedAsync();
        await using (var connection = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={h.DatabasePath}"))
        {
            await connection.OpenAsync();
            await using var cmd = connection.CreateCommand();
            cmd.CommandText = """UPDATE DatabaseRows SET ValuesJson = '{"txt11111":{"t":"mystery","v":1}}' WHERE NoteId = 'r0'""";
            await cmd.ExecuteNonQueryAsync();
        }

        var body = await OkAsync(h, $$$$"""{"writes":[{"noteId":"r0","set":{"txt11111":{{{{Text("x")}}}},"num11111":{"t":"number","v":1}}}]}""");

        Assert.Equal("readonly", body.GetProperty("skipped")[0].GetProperty("reason").GetString());
        var row = await RowAsync(h, "r0");
        Assert.IsType<RawCell>(row.Values["txt11111"]);
        Assert.Equal("""{"t":"number","v":1}""", Encoded(row, "num11111"));
    }

    // ---- Guarded -----------------------------------------------------------------------------------

    [Fact]
    public async Task AGuardedBatchSkipsEachStaleCaseWithItsReasonAndAppliesTheRest()
    {
        await using var h = await SeedAsync();
        await h.Databases.UpdateRowAsync("r0", row => row with { Values = new Dictionary<string, CellValue> { ["txt11111"] = new TextCell("text", "now") } });

        var body = await OkAsync(h, $$$$"""
            {"guarded":true,"writes":[
              {"noteId":"r0","set":{"txt11111":{{{{Text("back")}}}}},"expect":{"txt11111":{{{{Text("before")}}}}}},
              {"noteId":"r1","set":{"nope1111":{{{{Text("x")}}}},"old11111":{{{{Text("x")}}}},"sel11111":{"t":"select","v":"optX1111"},"num11111":{"t":"number","v":3}}}
            ]}
            """);

        var reasons = body.GetProperty("skipped").EnumerateArray().Select(s => $"{s.GetProperty("noteId").GetString()}:{s.GetProperty("propertyId").GetString()}:{s.GetProperty("reason").GetString()}").Order().ToList();
        Assert.Equal(["r0:txt11111:changed", "r1:nope1111:deleted", "r1:old11111:deleted", "r1:sel11111:option"], reasons);
        Assert.Equal("""{"t":"text","v":"now"}""", Encoded(await RowAsync(h, "r0"), "txt11111"));
        Assert.Equal("""{"t":"number","v":3}""", Encoded(await RowAsync(h, "r1"), "num11111"));
    }

    [Fact]
    public async Task ExpectTreatsAnEmptyCellAsAbsentAndIgnoresKeyOrderAndExtra()
    {
        await using var h = await SeedAsync();
        await h.Databases.UpdateRowAsync("r0", row => row with
        {
            Values = new Dictionary<string, CellValue>
            {
                ["chk11111"] = new CheckCell(true),
                ["txt11111"] = new TextCell("text", "kept"),
            },
        });

        // Unticking and undoing it: the undo expects "no cell" for the box and writes true back.
        await OkAsync(h, """{"writes":[{"noteId":"r0","set":{"chk11111":{"t":"check","v":false}}}]}""");
        Assert.Equal("none", Encoded(await RowAsync(h, "r0"), "chk11111"));
        var undo = await OkAsync(h, """{"guarded":true,"writes":[{"noteId":"r0","set":{"chk11111":{"t":"check","v":true}},"expect":{"chk11111":{"t":"check","v":false}}}]}""");
        Assert.Equal(0, undo.GetProperty("skipped").GetArrayLength());
        Assert.Equal("""{"t":"check","v":true}""", Encoded(await RowAsync(h, "r0"), "chk11111"));

        // null holds for an empty text cell, and an expected cell with other key order and an extra key holds.
        await OkAsync(h, """{"writes":[{"noteId":"r0","clear":["txt11111"]}]}""");
        var redo = await OkAsync(h, """
            {"guarded":true,"writes":[{"noteId":"r0","set":{"txt11111":{"t":"text","v":"kept"}},"expect":{"txt11111":null}},
                                      {"noteId":"r0x","set":{}}]}
            """);
        Assert.Equal("kept", (await RowAsync(h, "r0")).Values["txt11111"] is TextCell t ? t.Value : null);
        var reordered = await OkAsync(h, """{"guarded":true,"writes":[{"noteId":"r0","set":{"txt11111":{"t":"text","v":"x"}},"expect":{"txt11111":{"v":"kept","extra":1,"t":"text"}}}]}""");
        Assert.Equal(0, reordered.GetProperty("skipped").GetArrayLength());
        Assert.Equal(1, redo.GetProperty("skipped").GetArrayLength());
    }

    [Fact]
    public async Task ExpectCheckedAgainstTheTitleSkipsAChangedTitle()
    {
        await using var h = await SeedAsync();

        var body = await OkAsync(h, """{"guarded":true,"writes":[{"noteId":"r0","title":"Back","expect":{"title":"Not the title"}},{"noteId":"r1","title":"Back","expect":{"title":" Row 1 "}}]}""");

        Assert.Equal("title", body.GetProperty("skipped")[0].GetProperty("propertyId").GetString());
        Assert.Equal("Row 0", (await RowAsync(h, "r0")).Title);
        Assert.Equal("Back", (await RowAsync(h, "r1")).Title);
        var previous = body.GetProperty("previous").EnumerateArray().Single();
        Assert.Equal("Row 1", previous.GetProperty("value").GetString());
    }

    // ---- Options -----------------------------------------------------------------------------------

    [Fact]
    public async Task OptionNamesResolveByNameOrMintAndStatusNeverMints()
    {
        await using var h = await SeedAsync();

        var body = await OkAsync(h, """
            {"newOptions":{"sel11111":[{"name":"Gamma","color":"green"}]},
             "writes":[
              {"noteId":"r0","set":{"sel11111":{"t":"select","v":"","optionName":"gamma"},"mul11111":{"t":"multi","v":["tagA1111"],"optionNames":["ONE","Fresh","fresh"]},"sta11111":{"t":"status","v":"","optionName":"done"}}},
              {"noteId":"r1","set":{"sel11111":{"t":"select","v":"","optionName":"alpha"}}}
            ]}
            """);

        var options = body.GetProperty("database").GetProperty("properties").EnumerateArray()
            .Single(p => p.GetProperty("id").GetString() == "sel11111").GetProperty("config").GetProperty("options").EnumerateArray().ToList();
        Assert.Equal(3, options.Count);
        var gamma = options.Single(o => o.GetProperty("name").GetString() == "Gamma");
        Assert.Equal("green", gamma.GetProperty("color").GetString());

        var r0 = await RowAsync(h, "r0");
        Assert.Equal($$$$"""{"t":"select","v":"{{{{gamma.GetProperty("id").GetString()}}}}"}""", Encoded(r0, "sel11111"));
        var multi = Assert.IsType<MultiCell>(r0.Values["mul11111"]);
        Assert.Equal(2, multi.OptionIds.Count);
        var tagOptions = body.GetProperty("database").GetProperty("properties").EnumerateArray()
            .Single(p => p.GetProperty("id").GetString() == "mul11111").GetProperty("config").GetProperty("options").EnumerateArray().ToList();
        Assert.Equal(3, tagOptions.Count);
        Assert.Equal("""{"t":"status","v":"stoE1111"}""", Encoded(r0, "sta11111"));
        Assert.Equal("""{"t":"select","v":"optA1111"}""", Encoded(await RowAsync(h, "r1"), "sel11111"));
    }

    [Fact]
    public async Task OptionsAreNotMintedWhenTheBatchIsRefused()
    {
        await using var h = await SeedAsync();

        await AssertErrorAsync(
            await PostAsync(h, """{"newOptions":{"sel11111":[{"name":"Gamma"}]},"writes":[{"noteId":"r0","set":{"num11111":{"t":"text","v":"x"}}}]}"""),
            "database_cell_type");

        var record = await h.Databases.GetAsync("db-1");
        var options = record!.Properties.Select(e => e.Item!).Single(p => p.Id == "sel11111").Config!.Options!;
        Assert.Equal(2, options.Count);
    }

    // ---- New rows, titles, notices -----------------------------------------------------------------

    [Fact]
    public async Task NewRowsGoAfterTheNamedRowWithTheirTitlesCellsAndTheStatusDefault()
    {
        await using var h = await SeedAsync();

        var body = await OkAsync(h, $$$$"""
            {"newRows":{"afterRowId":"r0","rows":[
              {"title":"First","set":{"txt11111":{{{{Text("a")}}}}}},
              {"title":"Second","set":{"sta11111":{"t":"status","v":"stoE1111"}}}
            ]}}
            """);

        var created = body.GetProperty("created").EnumerateArray().Select(c => c.GetString()!).ToList();
        Assert.Equal(2, created.Count);
        var order = (await h.Databases.ListRowsAsync("db-1")).Select(r => r.NoteId).ToList();
        Assert.Equal(["r0", created[0], created[1], "r1", "r2"], order);
        var first = await RowAsync(h, created[0]);
        Assert.Equal("First", first.Title);
        Assert.Equal("""{"t":"status","v":"stoD1111"}""", Encoded(first, "sta11111"));
        Assert.Equal("""{"t":"status","v":"stoE1111"}""", Encoded(await RowAsync(h, created[1]), "sta11111"));
        Assert.Equal("First", (await h.Notes.GetNoteAsync(created[0]))!.Title);
        Assert.Empty(body.GetProperty("previous").EnumerateArray());
    }

    [Fact]
    public async Task ANewRowThatClearsTheStatusGetsNoDefault()
    {
        await using var h = await SeedAsync();

        var body = await OkAsync(h, """{"newRows":{"rows":[{"title":"n","clear":["sta11111"]}]}}""");

        var created = body.GetProperty("created")[0].GetString()!;
        Assert.Equal("none", Encoded(await RowAsync(h, created), "sta11111"));
    }

    [Fact]
    public async Task ABatchThatFailsAfterItsCellWritesWritesNothing()
    {
        await using var h = await SeedAsync();

        await AssertErrorAsync(
            await PostAsync(h, $$$$"""
                {"newOptions":{"sel11111":[{"name":"Gamma"}]},
                 "writes":[{"noteId":"r0","title":"Renamed","set":{"txt11111":{{{{Text("x")}}}}}}],
                 "newRows":{"afterRowId":"missing","rows":[{"title":"n"}]}}
                """),
            "database_neighbour_missing");

        var r0 = await RowAsync(h, "r0");
        Assert.Equal("none", Encoded(r0, "txt11111"));
        Assert.Equal("Row 0", r0.Title);
        Assert.Equal("Row 0", (await h.Notes.GetNoteAsync("r0"))!.Title);
        Assert.Equal(2, (await h.Databases.GetAsync("db-1"))!.Properties.Select(e => e.Item!).Single(p => p.Id == "sel11111").Config!.Options!.Count);
        Assert.Equal(3, (await h.Databases.ListRowsAsync("db-1")).Count);
    }

    [Fact]
    public async Task ATitleAndACellOfOneRowBothLandAndNoticesGoOutOncePerNote()
    {
        await using var h = await SeedAsync();
        var committed = 0;
        h.Databases.Committed += (_, _) => committed++;
        var metadata = new List<string?>();
        h.Store.Changed += (_, change) =>
        {
            if (change.Kind == NoteChangeKind.Metadata)
                metadata.Add(change.NoteId);
        };

        await OkAsync(h, $$$$"""{"writes":[{"noteId":"r0","title":"New title","set":{"txt11111":{{{{Text("x")}}}}}},{"noteId":"r1","title":"Other"}]}""");

        var r0 = await RowAsync(h, "r0");
        Assert.Equal("New title", r0.Title);
        Assert.Equal("""{"t":"text","v":"x"}""", Encoded(r0, "txt11111"));
        Assert.Equal("New title", (await h.Notes.GetNoteAsync("r0"))!.Title);
        Assert.Equal(1, committed);
        Assert.Equal(["r0", "r1"], metadata.Order().ToList());
    }

    [Fact]
    public async Task UpdatedAtStaysWhenEveryWriteIsSkippedSetsTheSameValueOrChangesOnlyTheTitle()
    {
        await using var h = await SeedAsync();
        await h.Databases.UpdateRowAsync("r0", row => row with { Values = new Dictionary<string, CellValue> { ["txt11111"] = new TextCell("text", "same") } });
        var stamps = new[] { "r0", "r1", "r2" }.ToDictionary(id => id, id => RowAsync(h, id).Result.UpdatedAt);
        var committed = 0;
        h.Databases.Committed += (_, _) => committed++;

        await OkAsync(h, $$$$"""
            {"writes":[
              {"noteId":"r0","set":{"txt11111":{{{{Text("same")}}}}}},
              {"noteId":"r1","title":"Only the title"},
              {"noteId":"r2","set":{"nope1111":{{{{Text("x")}}}}}}
            ],"guarded":true}
            """);
        await OkAsync(h, $$$$"""{"writes":[{"noteId":"r0","set":{"txt11111":{{{{Text("same")}}}}}}]}""");

        foreach (var id in stamps.Keys)
            Assert.Equal(stamps[id], (await RowAsync(h, id)).UpdatedAt);
        Assert.Equal(1, committed);
    }

    [Fact]
    public async Task ABatchThatChangesNothingRaisesNoCommit()
    {
        await using var h = await SeedAsync();
        var committed = 0;
        h.Databases.Committed += (_, _) => committed++;

        var body = await OkAsync(h, """{"writes":[]}""");

        Assert.Equal(0, committed);
        Assert.Equal(0, body.GetProperty("rows").GetArrayLength());
    }

    // ---- Answer size -------------------------------------------------------------------------------

    [Fact]
    public async Task AnswerCarriesTheRowsUpToAThousandAndAskForARefetchAbove()
    {
        await using var h = await SeedAsync(1001);
        string Writes(int count, int bump = 1) => string.Join(",", Enumerable.Range(0, count).Select(i => $$$$"""{"noteId":"r{{{{i}}}}","set":{"num11111":{"t":"number","v":{{{{i + bump}}}}}}}"""));

        var small = await OkAsync(h, $$$$"""{"writes":[{{{{Writes(1000)}}}}]}""");
        Assert.Equal(1000, small.GetProperty("rows").GetArrayLength());
        Assert.False(small.TryGetProperty("refetch", out _));

        var large = await OkAsync(h, $$$$"""{"writes":[{{{{Writes(1001, 2)}}}}]}""");
        Assert.Equal(0, large.GetProperty("rows").GetArrayLength());
        Assert.True(large.GetProperty("refetch").GetBoolean());
    }

    // ---- Limits ------------------------------------------------------------------------------------

    [Fact]
    public async Task LimitsRefuseAnUnguardedBatchBeforeAnythingIsRead()
    {
        await using var h = await SeedAsync();
        var long10001 = new string('x', 10_001);

        await AssertErrorAsync(await PostAsync(h, $$$$"""{"writes":[{"noteId":"r0","set":{"txt11111":{{{{Text(long10001)}}}}}}]}"""), "database_cell_too_long");
        await AssertErrorAsync(await PostAsync(h, """{"writes":[{"noteId":"r0"},{"noteId":"r0"}]}"""), "invalid_request");
        await AssertErrorAsync(await PostAsync(h, """{"writes":[{"noteId":""}]}"""), "invalid_request");
        await AssertErrorAsync(await PostAsync(h, """{"newOptions":{"sel11111":[{"name":""}]}}"""), "invalid_request");
        var rows = string.Join(",", Enumerable.Range(0, 1001).Select(i => $$$$"""{"title":"t{{{{i}}}}"}"""));
        await AssertErrorAsync(await PostAsync(h, $$$$"""{"newRows":{"rows":[{{{{rows}}}}]}}"""), "invalid_request");
        var writes = string.Join(",", Enumerable.Range(0, 5_001).Select(i => $$$$"""{"noteId":"n{{{{i}}}}"}"""));
        await AssertErrorAsync(await PostAsync(h, $$$$"""{"writes":[{{{{writes}}}}]}"""), "invalid_request");

        // A guarded undo may restore text over the limit, because the data was there before.
        var undo = await OkAsync(h, $$$$"""{"guarded":true,"writes":[{"noteId":"r0","set":{"txt11111":{{{{Text(long10001)}}}}}}]}""");
        Assert.Equal(1, undo.GetProperty("rows").GetArrayLength());
    }

    [Fact]
    public async Task ABodyOverTheCapAnswers413()
    {
        await using var h = await SeedAsync();
        var big = new string('x', (int)(Mnemo.Host.Databases.DatabaseBatchEndpoints.MaxBodyBytes + 1));

        var response = await PostAsync(h, $$$$"""{"writes":[{"noteId":"r0","title":"{{{{big}}}}"}]}""");

        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, response.StatusCode);
    }

    [Fact]
    public async Task ABatchOnAnUnknownDatabaseAnswers404()
    {
        await using var h = await SeedAsync();

        var response = await h.Client.PostAsync("/api/databases/nope/cells/batch", new StringContent("""{"writes":[]}""", Encoding.UTF8, "application/json"));

        await AssertErrorAsync(response, "unknown_database", HttpStatusCode.NotFound);
    }

    // ---- The single row route ----------------------------------------------------------------------

    private static Task<HttpResponseMessage> PutCellsAsync(DatabaseHttpHarness h, string noteId, string json) =>
        h.Client.PutAsync($"/api/databases/db-1/rows/{noteId}/cells", new StringContent(json, Encoding.UTF8, "application/json"));

    [Fact]
    public async Task TheSingleRowRouteAnswersWithWhatTheChangedCellsHeld()
    {
        await using var h = await SeedAsync();
        await h.Databases.UpdateRowAsync("r0", row => row with { Values = new Dictionary<string, CellValue> { ["txt11111"] = new TextCell("text", "old") } });

        var body = await ReadAsync(await PutCellsAsync(h, "r0", $$$$"""{"set":{"txt11111":{{{{Text("new")}}}},"num11111":{"t":"number","v":1}},"clear":["chk11111"]}"""));

        var previous = body.GetProperty("previous").EnumerateArray().ToDictionary(p => p.GetProperty("propertyId").GetString()!, p => p.GetProperty("value"));
        Assert.Equal(2, previous.Count);
        Assert.Equal("old", previous["txt11111"].GetProperty("v").GetString());
        Assert.Equal(JsonValueKind.Null, previous["num11111"].ValueKind);
    }

    [Fact]
    public async Task TheSingleRowRouteRefusesAForeignOptionIdAndAcceptsADeletedOne()
    {
        await using var h = await SeedAsync();

        await AssertErrorAsync(await PutCellsAsync(h, "r0", """{"set":{"oth11111":{"t":"select","v":"optA1111"}}}"""), "database_option_unknown");
        await ReadAsync(await PutCellsAsync(h, "r0", """{"set":{"mul11111":{"t":"multi","v":["tagB1111","tagA1111"]}}}"""));

        Assert.Equal("""{"t":"multi","v":["tagB1111","tagA1111"]}""", Encoded(await RowAsync(h, "r0"), "mul11111"));
    }

    [Fact]
    public async Task TheSingleRowRouteAndRowCreationRefuseTextOverTheLimit()
    {
        await using var h = await SeedAsync();
        var long10001 = new string('x', 10_001);

        await AssertErrorAsync(await PutCellsAsync(h, "r0", $$$$"""{"set":{"txt11111":{{{{Text(long10001)}}}}}}"""), "database_cell_too_long");
        await AssertErrorAsync(
            await h.Client.PostAsync("/api/databases/db-1/rows", new StringContent($$$$"""{"cells":{"txt11111":{{{{Text(long10001)}}}}}}""", Encoding.UTF8, "application/json")),
            "database_cell_too_long");
        await ReadAsync(await PutCellsAsync(h, "r0", $$$$"""{"set":{"txt11111":{{{{Text(new string('x', 10_000))}}}}}}"""));
    }

    [Fact]
    public async Task ACreatedOrEditedTimeCellIsSkippedAsReadOnlyInBothModesAndTheRestApplies()
    {
        await using var h = await SeedAsync();
        var item = $$$$"""{"noteId":"r0","set":{"cre11111":{"t":"text","v":"x"},"txt11111":{{{{Text("kept")}}}}}}""";

        foreach (var guarded in new[] { "false", "true" })
        {
            var body = await OkAsync(h, $$$$"""{"guarded":{{{{guarded}}}},"writes":[{{{{item}}}}]}""");
            var skipped = body.GetProperty("skipped").EnumerateArray().Single();
            Assert.Equal("cre11111", skipped.GetProperty("propertyId").GetString());
            Assert.Equal("readonly", skipped.GetProperty("reason").GetString());
            Assert.Equal("""{"t":"text","v":"kept"}""", Encoded(await RowAsync(h, "r0"), "txt11111"));
        }
    }

    [Fact]
    public async Task NamesInCellsMintAtMostThe1000OptionsAndAreTrimmed()
    {
        await using var h = await SeedAsync(1100);
        string Named(int from, int count) => string.Join(",", Enumerable.Range(from, count).Select(i =>
            $$$$"""{"noteId":"r{{{{i}}}}","set":{"oth11111":{"t":"select","v":"","optionName":"  Name {{{{i}}}} "}}}"""));

        await AssertErrorAsync(await PostAsync(h, $$$$"""{"writes":[{{{{Named(0, 1001)}}}}]}"""), "database_option_limit");
        Assert.Equal("none", Encoded(await RowAsync(h, "r0"), "oth11111"));

        await OkAsync(h, $$$$"""{"writes":[{{{{Named(0, 1000)}}}}]}""");
        var options = (await h.Databases.GetAsync("db-1"))!.Properties.Select(e => e.Item).OfType<DatabaseProperty>().Single(p => p.Id == "oth11111").Config!.Options!;
        Assert.Equal(1001, options.Count);
        Assert.Contains(options, o => o.Item?.Name == "Name 7");
    }

    [Fact]
    public async Task ABatchTextCellOverTheLimitAnswersTheCellTooLongCode()
    {
        await using var h = await SeedAsync();

        await AssertErrorAsync(await PostAsync(h, $$$$"""{"writes":[{"noteId":"r0","set":{"txt11111":{{{{Text(new string('x', 10_001))}}}}}}]}"""), "database_cell_too_long");
    }

    // ---- Timing ------------------------------------------------------------------------------------

    [Fact]
    public async Task TimedRunsAtTheRowCapAnswerWithTheRightCounts()
    {
        await using var h = await SeedAsync(5_000);
        string UpdateAll(int n) => string.Join(",", Enumerable.Range(0, 5_000).Select(i =>
            $$$$"""{"noteId":"r{{{{i}}}}","set":{"num11111":{"t":"number","v":{{{{i + n}}}}},"txt11111":{{{{Text("v" + n)}}}},"chk11111":{"t":"check","v":true},"tx211111":{{{{Text("a" + n)}}}},"tx311111":{{{{Text("b" + n)}}}},"tx411111":{{{{Text("c" + n)}}}},"tx511111":{{{{Text("d" + n)}}}},"tx611111":{{{{Text("e" + n)}}}},"tx711111":{{{{Text("f" + n)}}}},"sel11111":{"t":"select","v":"optA1111"}}}"""));

        var watch = Stopwatch.StartNew();
        var body = await OkAsync(h, $$$$"""{"writes":[{{{{UpdateAll(1)}}}}]}""");
        watch.Stop();
        output.WriteLine($"5,000 rows by 10 cells: {watch.ElapsedMilliseconds} ms, previous {body.GetProperty("previous").GetArrayLength()}");
        Assert.Equal(50_000, body.GetProperty("previous").GetArrayLength());
        var rows = await h.Databases.ListRowsAsync("db-1");
        Assert.Equal(5_000, rows.Count(r => r.Values["chk11111"] is CheckCell { Value: true }));

        var titles = string.Join(",", Enumerable.Range(0, 1000).Select(i => $$$$"""{"noteId":"r{{{{i}}}}","title":"T{{{{i}}}}"}"""));
        watch.Restart();
        var renamed = await OkAsync(h, $$$$"""{"writes":[{{{{titles}}}}]}""");
        watch.Stop();
        output.WriteLine($"1,000 title changes: {watch.ElapsedMilliseconds} ms");
        Assert.Equal(1000, renamed.GetProperty("previous").GetArrayLength());
        Assert.Equal(1000, (await h.Databases.ListRowsAsync("db-1")).Count(r => r.Title.StartsWith('T')));

        var fresh = string.Join(",", Enumerable.Range(0, 1000).Select(i => $$$$"""{"title":"N{{{{i}}}}"}"""));
        watch.Restart();
        var created = await OkAsync(h, $$$$"""{"newRows":{"rows":[{{{{fresh}}}}]}}""");
        watch.Stop();
        output.WriteLine($"creating 1,000 rows: {watch.ElapsedMilliseconds} ms");
        Assert.Equal(1000, created.GetProperty("created").GetArrayLength());
        Assert.Equal(6_000, (await h.Databases.ListRowsAsync("db-1")).Count);
    }
}
