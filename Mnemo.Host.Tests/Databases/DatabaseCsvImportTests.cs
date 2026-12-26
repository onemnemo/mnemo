using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Mnemo.Host.Databases;
using Mnemo.Host.Transfer;
using Mnemo.Infrastructure.Services.Databases.Model;

namespace Mnemo.Host.Tests.Databases;

public sealed class DatabaseCsvImportTests
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private static MultipartFormDataContent Upload(string text, string fileName = "Books.csv") =>
        Upload(Encoding.UTF8.GetBytes(text), fileName);

    private static MultipartFormDataContent Upload(byte[] bytes, string fileName)
    {
        var form = new MultipartFormDataContent();
        form.Add(new ByteArrayContent(bytes), "file", fileName);
        return form;
    }

    private static async Task<CsvUploadDto> UploadAsync(DatabaseHttpHarness h, string text)
    {
        var response = await h.Client.PostAsync("/api/databases/import/csv/uploads", Upload(text));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<CsvUploadDto>(Json))!;
    }

    private static Task<HttpResponseMessage> ImportAsync(DatabaseHttpHarness h, string uploadId, string? title = null) =>
        h.Client.PostAsJsonAsync("/api/databases/import/csv", new { uploadId, title });

    private static async Task<string> ErrorCodeAsync(HttpResponseMessage response)
    {
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return body.RootElement.GetProperty("error").GetString()!;
    }

    [Fact]
    public async Task An_upload_reports_the_columns_and_their_types()
    {
        await using var h = new DatabaseHttpHarness();
        await h.StartAsync();

        var upload = await UploadAsync(h, "Title,Pages,Read,Finished,Notes\nDune,412,yes,2026-03-01,good\nEmma,,no,,\n");

        Assert.Equal(2, upload.RowCount);
        Assert.Equal(
            [("Title", "title"), ("Pages", "number"), ("Read", "check"), ("Finished", "date"), ("Notes", "text")],
            upload.Columns.Select(c => (c.Name, c.Type)));
        Assert.Empty(upload.Warnings);
    }

    [Fact]
    public async Task An_import_makes_a_page_database_with_every_row_and_cell()
    {
        await using var h = new DatabaseHttpHarness();
        await h.StartAsync();
        var upload = await UploadAsync(h, "Title,Pages,Read\nDune,412,yes\nEmma,,no\n");

        var response = await ImportAsync(h, upload.UploadId);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var imported = (await response.Content.ReadFromJsonAsync<CsvImportedDto>(Json))!;
        Assert.Equal(2, imported.RowCount);
        var host = (await h.Notes.GetNoteAsync(imported.HostNoteId))!;
        Assert.Equal("Books", host.Title);
        var database = (await h.Databases.GetAsync(imported.DatabaseId))!;
        Assert.Equal(DatabaseNames.PlacementPage, database.Placement);
        Assert.True(await h.Databases.IsLiveAsync(database.Id));
        var rows = await h.Databases.ListRowsAsync(database.Id);
        Assert.Equal(["Dune", "Emma"], rows.Select(r => r.Title));
        var pages = database.Properties.Single(p => p.Item!.Name == "Pages").Item!.Id;
        Assert.Equal(412, Assert.IsType<NumberCell>(rows[0].Values[pages]).Value);
        Assert.Equal(2, rows[0].Values.Count);
        Assert.Empty(rows[1].Values);
        Assert.Contains(h.Events.Published, e => e.Type == DatabaseCsvImportEndpoints.ProgressEvent);
    }

    [Fact]
    public async Task A_cancel_halfway_leaves_nothing_behind()
    {
        await using var h = new DatabaseHttpHarness();
        await h.StartAsync();
        var csv = new StringBuilder("Title,Count\n");
        for (var i = 0; i < 40_000; i++)
            csv.Append("Row ").Append(i).Append(',').Append(i).Append('\n');
        var upload = await UploadAsync(h, csv.ToString());
        var before = (await h.Notes.GetAllNoteSummariesAsync()).Count;
        var cancelledAt = 0;
        var total = 0;
        h.Events.OnPublish = e =>
        {
            if (e.Type != DatabaseCsvImportEndpoints.ProgressEvent)
                return;
            var data = JsonSerializer.SerializeToElement(e.Data);
            var done = data.GetProperty("done").GetInt32();
            total = data.GetProperty("total").GetInt32();
            if (data.GetProperty("phase").GetString() == "writing"
                && done >= total / 2
                && Interlocked.CompareExchange(ref cancelledAt, done, 0) == 0)
            {
                Assert.Equal(HttpStatusCode.NoContent, h.Client.DeleteAsync($"/api/databases/import/csv/{upload.UploadId}").GetAwaiter().GetResult().StatusCode);
            }
        };

        var response = await ImportAsync(h, upload.UploadId);

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal("import_cancelled", await ErrorCodeAsync(response));
        Assert.InRange(cancelledAt, total / 2, total - 1);
        Assert.Empty(await h.Databases.ListAsync());
        Assert.Equal(before, (await h.Notes.GetAllNoteSummariesAsync()).Count);
    }

    [Fact]
    public async Task A_cancel_before_the_import_starts_is_kept()
    {
        await using var h = new DatabaseHttpHarness();
        await h.StartAsync();
        var upload = await UploadAsync(h, "Title\nA\n");

        Assert.Equal(HttpStatusCode.NoContent, (await h.Client.DeleteAsync($"/api/databases/import/csv/{upload.UploadId}")).StatusCode);
        var response = await ImportAsync(h, upload.UploadId);

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal("import_cancelled", await ErrorCodeAsync(response));
        Assert.Empty(await h.Databases.ListAsync());
    }

    [Theory]
    [InlineData("", "csv_empty")]
    [InlineData("\n\n", "csv_empty")]
    public async Task A_file_with_no_rows_is_refused(string text, string code)
    {
        await using var h = new DatabaseHttpHarness();
        await h.StartAsync();

        var response = await h.Client.PostAsync("/api/databases/import/csv/uploads", Upload(text.Length == 0 ? "\n" : text));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(code, await ErrorCodeAsync(response));
    }

    [Theory]
    [InlineData(5001, 1, "csv_too_large")]
    [InlineData(1, 201, "csv_too_wide")]
    public async Task Preview_refuses_excess_rows_or_fields_before_creating_a_database(int count, int width, string code)
    {
        await using var h = new DatabaseHttpHarness();
        await h.StartAsync();
        var header = string.Join(',', Enumerable.Range(0, 200).Select(i => $"C{i}"));
        var row = string.Join(',', Enumerable.Repeat("x", width));
        var text = header + "\n" + string.Concat(Enumerable.Repeat(row + "\n", count));
        var response = await h.Client.PostAsync("/api/databases/import/csv/uploads", Upload(text));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(code, await ErrorCodeAsync(response));
        Assert.Empty(await h.Databases.ListAsync());
    }

    [Fact]
    public async Task A_file_wider_than_200_columns_is_refused()
    {
        await using var h = new DatabaseHttpHarness();
        await h.StartAsync();
        var header = string.Join(',', Enumerable.Range(0, 201).Select(i => $"C{i}"));

        var response = await h.Client.PostAsync("/api/databases/import/csv/uploads", Upload(header + "\n"));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("csv_too_wide", await ErrorCodeAsync(response));
    }

    [Fact]
    public async Task Sync_on_closes_the_routes()
    {
        await using var h = new DatabaseHttpHarness();
        await h.StartAsync();
        h.SyncState.IsEnabled = true;

        var response = await h.Client.PostAsync("/api/databases/import/csv/uploads", Upload("Title\nA\n"));
        var import = await ImportAsync(h, "0123456789abcdef0123456789abcdef");

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Equal("databases_sync_on", await ErrorCodeAsync(response));
        Assert.Equal(HttpStatusCode.Forbidden, import.StatusCode);
        Assert.Equal("databases_sync_on", await ErrorCodeAsync(import));
    }

    [Fact]
    public async Task Developer_mode_off_leaves_the_routes_open()
    {
        await using var h = new DatabaseHttpHarness();
        await h.StartAsync();
        await h.Settings.SetAsync("App.DeveloperMode", false);

        var upload = await UploadAsync(h, "Title\nA\n");
        var response = await ImportAsync(h, upload.UploadId);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task An_upload_that_is_gone_answers_unknown_upload()
    {
        await using var h = new DatabaseHttpHarness();
        await h.StartAsync();

        var response = await ImportAsync(h, "0123456789abcdef0123456789abcdef");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("unknown_upload", await ErrorCodeAsync(response));
    }

    [Fact]
    public async Task A_cancel_never_deletes_the_staged_file_of_another_import()
    {
        await using var h = new DatabaseHttpHarness();
        await h.StartAsync();
        var (stagingId, path) = TransferStagingStore.CreateUpload("notes.md");
        await File.WriteAllTextAsync(path, "# Note");
        try
        {
            Assert.Equal(HttpStatusCode.NoContent, (await h.Client.DeleteAsync($"/api/databases/import/csv/{stagingId}")).StatusCode);

            Assert.True(File.Exists(path));
        }
        finally
        {
            TransferStagingStore.DeleteUpload(stagingId);
        }
    }

    [Fact]
    public async Task A_windows_1252_file_reads_with_a_warning()
    {
        await using var h = new DatabaseHttpHarness();
        await h.StartAsync();
        // "Café" with é as the single byte 0xE9, which is not valid UTF-8.
        var bytes = Encoding.ASCII.GetBytes("Title\nCaf").Concat(new byte[] { 0xE9, (byte)'\n' }).ToArray();

        var response = await h.Client.PostAsync("/api/databases/import/csv/uploads", Upload(bytes, "Old.csv"));
        var upload = (await response.Content.ReadFromJsonAsync<CsvUploadDto>(Json))!;
        var imported = (await (await ImportAsync(h, upload.UploadId)).Content.ReadFromJsonAsync<CsvImportedDto>(Json))!;

        Assert.Contains("CsvReadAsWindows1252", upload.Warnings);
        Assert.Equal("Café", Assert.Single(await h.Databases.ListRowsAsync(imported.DatabaseId)).Title);
    }
}
