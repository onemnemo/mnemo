using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Mnemo.Host.Contracts;
using Xunit;

namespace Mnemo.Host.Tests.Notes;

public sealed class NoteHeightsHttpTests
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    [Fact]
    public async Task AnEmptyTableReturnsNoRows()
    {
        await using var h = new NoteContentHttpHarness();
        await h.StartAsync();
        var id = await CreateNoteWithBlockAsync(h, "abcde");

        var response = await h.Client.GetAsync($"/api/notes/{id}/heights?profile=1&width=640");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var rows = Parse<NoteBlockHeightsDto>(await response.Content.ReadAsStringAsync());
        Assert.Empty(rows.Sids);
        Assert.Empty(rows.Hashes);
        Assert.Empty(rows.Heights);
    }

    [Fact]
    public async Task APutIsReadBackForTheSameProfileAndWidthOnly()
    {
        await using var h = new NoteContentHttpHarness();
        await h.StartAsync();
        var id = await CreateNoteWithBlockAsync(h, "abcde");

        var put = await PutAsync(h, id, new { profile = 1, width = 640, sids = new[] { "abcde" }, hashes = new[] { 3_000_000_000L }, heights = new[] { 26.4 } });
        Assert.Equal(HttpStatusCode.NoContent, put.StatusCode);

        var same = Parse<NoteBlockHeightsDto>(await (await h.Client.GetAsync($"/api/notes/{id}/heights?profile=1&width=640")).Content.ReadAsStringAsync());
        Assert.Equal(["abcde"], same.Sids);
        Assert.Equal([3_000_000_000L], same.Hashes);
        Assert.Equal([26.4], same.Heights);

        var other = Parse<NoteBlockHeightsDto>(await (await h.Client.GetAsync($"/api/notes/{id}/heights?profile=1&width=720")).Content.ReadAsStringAsync());
        Assert.Empty(other.Sids);
    }

    [Fact]
    public async Task AnUnknownNoteIsA404OnBothRoutes()
    {
        await using var h = new NoteContentHttpHarness();
        await h.StartAsync();

        var get = await h.Client.GetAsync("/api/notes/nope/heights?profile=1&width=640");
        var put = await PutAsync(h, "nope", new { profile = 1, width = 640, sids = new[] { "abcde" }, hashes = new[] { 1L }, heights = new[] { 20.0 } });

        Assert.Equal(HttpStatusCode.NotFound, get.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, put.StatusCode);
        Assert.Equal("unknown_note", Parse<ErrorDto>(await put.Content.ReadAsStringAsync()).Error);
    }

    [Theory]
    [InlineData(1, 0)]
    [InlineData(-1, 640)]
    public async Task AMissingOrBadKeyIsRejected(int profile, int width)
    {
        await using var h = new NoteContentHttpHarness();
        await h.StartAsync();
        var id = await CreateNoteWithBlockAsync(h, "abcde");

        var get = await h.Client.GetAsync($"/api/notes/{id}/heights?profile={profile}&width={width}");
        var put = await PutAsync(h, id, new { profile, width, sids = new[] { "abcde" }, hashes = new[] { 1L }, heights = new[] { 20.0 } });

        Assert.Equal(HttpStatusCode.BadRequest, get.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, put.StatusCode);
    }

    [Fact]
    public async Task ABatchWithMismatchedArraysOrABadHeightWritesNothing()
    {
        await using var h = new NoteContentHttpHarness();
        await h.StartAsync();
        var id = await CreateNoteWithBlockAsync(h, "abcde");

        var mismatched = await PutAsync(h, id, new { profile = 1, width = 640, sids = new[] { "abcde" }, hashes = new[] { 1L, 2L }, heights = new[] { 20.0 } });
        var negative = await PutAsync(h, id, new { profile = 1, width = 640, sids = new[] { "abcde" }, hashes = new[] { 1L }, heights = new[] { -5.0 } });

        Assert.Equal(HttpStatusCode.BadRequest, mismatched.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, negative.StatusCode);
        var rows = Parse<NoteBlockHeightsDto>(await (await h.Client.GetAsync($"/api/notes/{id}/heights?profile=1&width=640")).Content.ReadAsStringAsync());
        Assert.Empty(rows.Sids);
    }

    [Fact]
    public async Task BothRoutesAreClosedUntilTheMigrationCompletes()
    {
        await using var h = new NoteContentHttpHarness();
        await h.StartAsync(migrated: false);

        var get = await h.Client.GetAsync("/api/notes/any/heights?profile=1&width=640");

        Assert.Equal(HttpStatusCode.ServiceUnavailable, get.StatusCode);
    }

    private static async Task<string> CreateNoteWithBlockAsync(NoteContentHttpHarness h, string sid)
    {
        var created = await h.Client.PostAsync("/api/notes", JsonBody(new { title = "Heights" }));
        created.EnsureSuccessStatusCode();
        var note = Parse<NoteDto>(await created.Content.ReadAsStringAsync());
        var block = new
        {
            type = "Text",
            sid,
            spans = new[] { new { kind = "text", text = "x" } },
            payload = new { kind = "empty" },
        };
        var commit = await h.Client.PutAsync($"/api/notes/{note.Id}/content", JsonBody(new { baseVer = note.Ver, requestId = "r1", blocks = new[] { block } }));
        commit.EnsureSuccessStatusCode();
        return note.Id;
    }

    private static Task<HttpResponseMessage> PutAsync(NoteContentHttpHarness h, string id, object body) =>
        h.Client.PutAsync($"/api/notes/{id}/heights", JsonBody(body));

    private static StringContent JsonBody(object body) =>
        new(JsonSerializer.Serialize(body, Json), Encoding.UTF8, "application/json");

    private static T Parse<T>(string json) =>
        JsonSerializer.Deserialize<T>(json, Json)!;
}
