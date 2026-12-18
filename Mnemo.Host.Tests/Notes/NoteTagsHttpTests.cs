using System;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Mnemo.Host.Contracts;
using Xunit;

namespace Mnemo.Host.Tests.Notes;

public sealed class NoteTagsHttpTests
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    [Fact]
    public async Task ReplacingATagOnOnePageLeavesOtherPagesAlone()
    {
        await using var h = new NoteContentHttpHarness();
        await h.StartAsync();
        var a = await CreateNoteAsync(h, "A", "bio", "exam");
        var b = await CreateNoteAsync(h, "B", "bio");

        await Edit(h, a.Id, add: ["biology"], remove: ["bio"]);

        Assert.Equal(["exam", "biology"], (await ReadNoteAsync(h, a.Id)).Tags);
        Assert.Equal(["bio"], (await ReadNoteAsync(h, b.Id)).Tags);
    }

    [Fact]
    public async Task ReplacingATagWithOneThePageHasMergesThem()
    {
        await using var h = new NoteContentHttpHarness();
        await h.StartAsync();
        var note = await CreateNoteAsync(h, "A", "cells", "Biology");

        await Edit(h, note.Id, add: ["biology"], remove: ["cells"]);

        Assert.Equal(["Biology"], (await ReadNoteAsync(h, note.Id)).Tags);
    }

    [Fact]
    public async Task ACaseOnlyReplacementChangesTheSpelling()
    {
        await using var h = new NoteContentHttpHarness();
        await h.StartAsync();
        var note = await CreateNoteAsync(h, "A", "Bio");

        await Edit(h, note.Id, add: ["bio"], remove: ["Bio"]);

        Assert.Equal(["bio"], (await ReadNoteAsync(h, note.Id)).Tags);
    }

    [Fact]
    public async Task AnEditThatChangesNothingLeavesTheNoteUntouched()
    {
        await using var h = new NoteContentHttpHarness();
        await h.StartAsync();
        var note = await CreateNoteAsync(h, "A", "bio");
        var before = await ReadNoteAsync(h, note.Id);

        await Edit(h, note.Id, add: ["BIO"], remove: ["missing"]);

        var after = await ReadNoteAsync(h, note.Id);
        Assert.Equal(["bio"], after.Tags);
        Assert.Equal(before.ModifiedAt, after.ModifiedAt);
    }

    [Fact]
    public async Task AnEditTouchesOnlyTheTagsAndAppliesToTheStoredOnes()
    {
        await using var h = new NoteContentHttpHarness();
        await h.StartAsync();
        var note = await CreateNoteAsync(h, "Keep me", "bio");
        var put = await h.Client.PutAsync($"/api/notes/{note.Id}/metadata", JsonBody(new
        {
            title = "Keep me",
            folderId = (string?)null,
            parentNoteId = (string?)null,
            order = 3,
            isFavorite = true,
            emoji = (string?)null,
            cover = (string?)null,
            coverCrop = (string?)null,
            tags = new[] { "bio", "exam" },
        }));
        put.EnsureSuccessStatusCode();

        await Edit(h, note.Id, add: ["new"], remove: []);

        var stored = await ReadNoteAsync(h, note.Id);
        Assert.Equal(["bio", "exam", "new"], stored.Tags);
        Assert.Equal("Keep me", stored.Title);
        Assert.Equal(3, stored.Order);
        Assert.True(stored.IsFavorite);
        Assert.Equal(note.Ver, stored.Ver);
    }

    [Fact]
    public async Task AMetadataSaveWithoutTagsKeepsTheStoredTags()
    {
        await using var h = new NoteContentHttpHarness();
        await h.StartAsync();
        var note = await CreateNoteAsync(h, "Keep me", "bio", "exam");

        await PutMetadata(h, note.Id, new { title = "Renamed", order = 0 });

        Assert.Equal(["bio", "exam"], (await ReadNoteAsync(h, note.Id)).Tags);
    }

    [Fact]
    public async Task AMetadataSaveWithATagListReplacesTheStoredTags()
    {
        await using var h = new NoteContentHttpHarness();
        await h.StartAsync();
        var note = await CreateNoteAsync(h, "Keep me", "bio", "exam");

        await PutMetadata(h, note.Id, new { title = "Keep me", order = 0, tags = new[] { "only" } });
        Assert.Equal(["only"], (await ReadNoteAsync(h, note.Id)).Tags);

        await PutMetadata(h, note.Id, new { title = "Keep me", order = 0, tags = Array.Empty<string>() });
        Assert.Empty((await ReadNoteAsync(h, note.Id)).Tags);
    }

    [Fact]
    public async Task RenamingATagKeepsItsPlaceInTheList()
    {
        await using var h = new NoteContentHttpHarness();
        await h.StartAsync();
        var note = await CreateNoteAsync(h, "Order", "a", "b", "c");

        await Rename(h, note.Id, "b", "beta");

        Assert.Equal(["a", "beta", "c"], (await ReadNoteAsync(h, note.Id)).Tags);
    }

    [Fact]
    public async Task ACaseOnlyRenameKeepsItsPlaceInTheList()
    {
        await using var h = new NoteContentHttpHarness();
        await h.StartAsync();
        var note = await CreateNoteAsync(h, "Order", "a", "bio", "c");

        await Rename(h, note.Id, "bio", "Bio");

        Assert.Equal(["a", "Bio", "c"], (await ReadNoteAsync(h, note.Id)).Tags);
    }

    [Fact]
    public async Task RenamingOntoATagTheNoteAlreadyHasKeepsTheExistingOneInPlace()
    {
        await using var h = new NoteContentHttpHarness();
        await h.StartAsync();
        var note = await CreateNoteAsync(h, "Order", "a", "b", "c");

        await Rename(h, note.Id, "c", "A");

        Assert.Equal(["a", "b"], (await ReadNoteAsync(h, note.Id)).Tags);
    }

    [Fact]
    public async Task RenamingATagTheNoteLacksChangesNothing()
    {
        await using var h = new NoteContentHttpHarness();
        await h.StartAsync();
        var note = await CreateNoteAsync(h, "Order", "a", "b");

        await Rename(h, note.Id, "zzz", "new");

        Assert.Equal(["a", "b"], (await ReadNoteAsync(h, note.Id)).Tags);
    }

    [Fact]
    public async Task EditingTagsOnAnUnknownNoteIsNotFound()
    {
        await using var h = new NoteContentHttpHarness();
        await h.StartAsync();

        var response = await h.Client.PostAsync("/api/notes/ghost/tags", JsonBody(new { add = new[] { "x" } }));

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task ATagIsRemovedFromEveryPageAndRestoredInItsPlaceWithoutANewEditTime()
    {
        await using var h = new NoteContentHttpHarness();
        await h.StartAsync();
        var a = await CreateNoteAsync(h, "A", "exam", "Maths");
        var b = await CreateNoteAsync(h, "B", "maths");
        var before = await ReadNoteAsync(h, a.Id);

        var removed = await h.Client.PostAsync("/api/notes/tags/remove", JsonBody(new { tag = " maths " }));
        Assert.Equal(HttpStatusCode.OK, removed.StatusCode);
        var body = await removed.Content.ReadAsStringAsync();
        using (var doc = JsonDocument.Parse(body))
        {
            var places = doc.RootElement.GetProperty("places");
            Assert.Equal(2, places.GetArrayLength());
            var first = places.EnumerateArray().First(p => p.GetProperty("noteId").GetString() == a.Id);
            Assert.Equal(1, first.GetProperty("index").GetInt32());
            Assert.Equal("Maths", first.GetProperty("tag").GetString());
        }
        Assert.Equal(["exam"], (await ReadNoteAsync(h, a.Id)).Tags);
        Assert.Empty((await ReadNoteAsync(h, b.Id)).Tags ?? []);

        var restored = await h.Client.PostAsync("/api/notes/tags/restore", new StringContent(body, Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.OK, restored.StatusCode);
        var after = await ReadNoteAsync(h, a.Id);
        Assert.Equal(["exam", "Maths"], after.Tags);
        Assert.Equal(["maths"], (await ReadNoteAsync(h, b.Id)).Tags);
        Assert.Equal(before.ModifiedAt, after.ModifiedAt);
    }

    [Fact]
    public async Task ATagIsRenamedOnEveryPageAndTheChangedIdsComeBack()
    {
        await using var h = new NoteContentHttpHarness();
        await h.StartAsync();
        var a = await CreateNoteAsync(h, "A", "math");
        var b = await CreateNoteAsync(h, "B", "bio");

        var response = await h.Client.PostAsync("/api/notes/tags/rename", JsonBody(new { from = "math", to = " maths " }));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var ids = Parse<NoteIdsDto>(await response.Content.ReadAsStringAsync()).NoteIds;
        Assert.Equal([a.Id], ids);
        Assert.Equal(["maths"], (await ReadNoteAsync(h, a.Id)).Tags);
        Assert.Equal(["bio"], (await ReadNoteAsync(h, b.Id)).Tags);
    }

    [Fact]
    public async Task BlankNamesAreRefusedAndBlankPlacesAreSkipped()
    {
        await using var h = new NoteContentHttpHarness();
        await h.StartAsync();
        var a = await CreateNoteAsync(h, "A", "bio");

        Assert.Equal(HttpStatusCode.BadRequest, (await h.Client.PostAsync("/api/notes/tags/remove", JsonBody(new { tag = "  " }))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await h.Client.PostAsync("/api/notes/tags/rename", JsonBody(new { from = "bio", to = " " }))).StatusCode);

        var restored = await h.Client.PostAsync("/api/notes/tags/restore", JsonBody(new
        {
            places = new object[] { new { noteId = a.Id, index = -3, tag = " " }, new { noteId = "", index = 0, tag = "x" }, new { noteId = a.Id, index = -3, tag = "exam" } },
        }));
        Assert.Equal(HttpStatusCode.OK, restored.StatusCode);
        Assert.Equal(["exam", "bio"], (await ReadNoteAsync(h, a.Id)).Tags);
    }

    private static async Task Rename(NoteContentHttpHarness h, string id, string from, string to)
    {
        var response = await h.Client.PostAsync($"/api/notes/{id}/tags/rename", JsonBody(new { from, to }));
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
    }

    private static async Task PutMetadata(NoteContentHttpHarness h, string id, object body)
    {
        var response = await h.Client.PutAsync($"/api/notes/{id}/metadata", JsonBody(body));
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
    }

    private static async Task Edit(NoteContentHttpHarness h, string id, string[] add, string[] remove)
    {
        var response = await h.Client.PostAsync($"/api/notes/{id}/tags", JsonBody(new { add, remove }));
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
    }

    private static async Task<NoteDto> CreateNoteAsync(NoteContentHttpHarness h, string title, params string[] tags)
    {
        var response = await h.Client.PostAsync("/api/notes", JsonBody(new { title }));
        response.EnsureSuccessStatusCode();
        var note = Parse<NoteDto>(await response.Content.ReadAsStringAsync());
        if (tags.Length > 0)
        {
            var tagged = await h.Client.PostAsync($"/api/notes/{note.Id}/tags", JsonBody(new { add = tags }));
            tagged.EnsureSuccessStatusCode();
        }

        return await ReadNoteAsync(h, note.Id);
    }

    private static async Task<NoteDto> ReadNoteAsync(NoteContentHttpHarness h, string noteId)
    {
        var response = await h.Client.GetAsync($"/api/notes/{noteId}");
        response.EnsureSuccessStatusCode();
        return Parse<NoteDto>(await response.Content.ReadAsStringAsync());
    }

    private static StringContent JsonBody(object body) =>
        new(JsonSerializer.Serialize(body, Json), Encoding.UTF8, "application/json");

    private static T Parse<T>(string json) =>
        JsonSerializer.Deserialize<T>(json, Json) ?? throw new InvalidOperationException("empty body");
}
