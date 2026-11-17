using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Mnemo.Core.Models.Inbox;
using Mnemo.Core.Services;
using Mnemo.Host.Composition;
using Mnemo.Host.Events;
using Mnemo.Host.Inbox;
using Mnemo.Host.Lifecycle;
using Mnemo.Host.Tests.Lifecycle;
using TemporaryDataRoot = Mnemo.Host.Tests.Flashcards.FlashcardAssetUploadHttpTests.TemporaryDataRoot;

namespace Mnemo.Host.Tests.Inbox;

/// <summary>The inbox routes over the real backend graph on a throwaway profile.</summary>
[Collection(DataRootCollection.Name)]
public sealed class InboxEndpointTests
{
    private sealed class Rig : IAsyncDisposable
    {
        private readonly TemporaryDataRoot _root = new();
        private readonly WebApplication _app;

        private Rig(WebApplication app) => _app = app;

        public HttpClient Client { get; private set; } = null!;

        public IServiceProvider Services => _app.Services;

        public IInboxService Inbox => _app.Services.GetRequiredService<IInboxService>();

        public static async Task<Rig> StartAsync()
        {
            var builder = WebApplication.CreateBuilder();
            builder.WebHost.UseTestServer();
            builder.Logging.ClearProviders();
            var modules = HostComposition.DiscoverModules(out var failures);
            HostComposition.AddMnemoBackend(builder.Services, modules);

            var app = builder.Build();
            var rig = new Rig(app);
            await HostComposition.InitializeBackendAsync(app.Services, failures);
            app.MapInbox();
            app.MapLifecycle();
            await app.StartAsync();
            rig.Client = app.GetTestClient();
            return rig;
        }

        public async ValueTask DisposeAsync()
        {
            Client.Dispose();
            await _app.StopAsync();
            await _app.DisposeAsync();
            _root.Dispose();
        }
    }

    private static async Task<JsonElement> ReadAsync(HttpResponseMessage response)
    {
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return body.RootElement.Clone();
    }

    [Fact]
    public async Task An_empty_inbox_lists_nothing_in_every_view()
    {
        await using var rig = await Rig.StartAsync();

        foreach (var view in new[] { "all", "unread", "archived" })
        {
            var response = await rig.Client.GetAsync($"/api/inbox?view={view}");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal(0, (await ReadAsync(response)).GetArrayLength());
        }
    }

    [Fact]
    public async Task An_unknown_view_is_refused()
    {
        await using var rig = await Rig.StartAsync();

        var response = await rig.Client.GetAsync("/api/inbox?view=everything");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Read_and_archive_move_an_item_between_views()
    {
        await using var rig = await Rig.StartAsync();
        var item = await rig.Inbox.AddAsync(new InboxItemDraft(InboxKinds.BackupFailed, "Backup failed", "disk full"));

        var all = await ReadAsync(await rig.Client.GetAsync("/api/inbox"));
        Assert.Equal(item.Id, all[0].GetProperty("id").GetString());
        Assert.Equal("backup-failed", all[0].GetProperty("kind").GetString());
        Assert.Equal(JsonValueKind.Null, all[0].GetProperty("readAt").ValueKind);

        Assert.Equal(HttpStatusCode.NoContent, (await rig.Client.PutAsync($"/api/inbox/{item.Id}/read", null)).StatusCode);
        Assert.Equal(0, (await ReadAsync(await rig.Client.GetAsync("/api/inbox?view=unread"))).GetArrayLength());

        Assert.Equal(HttpStatusCode.NoContent, (await rig.Client.PutAsync($"/api/inbox/{item.Id}/archive", null)).StatusCode);
        Assert.Equal(0, (await ReadAsync(await rig.Client.GetAsync("/api/inbox"))).GetArrayLength());
        Assert.Equal(1, (await ReadAsync(await rig.Client.GetAsync("/api/inbox?view=archived"))).GetArrayLength());
    }

    [Fact]
    public async Task An_unknown_item_is_not_found()
    {
        await using var rig = await Rig.StartAsync();

        Assert.Equal(HttpStatusCode.NotFound, (await rig.Client.PutAsync("/api/inbox/nope/read", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await rig.Client.PutAsync("/api/inbox/nope/archive", null)).StatusCode);
    }

    [Fact]
    public async Task Read_all_then_archive_read_clears_the_list()
    {
        await using var rig = await Rig.StartAsync();
        await rig.Inbox.AddAsync(new InboxItemDraft(InboxKinds.ImportFailed, "Import failed"));
        await rig.Inbox.AddAsync(new InboxItemDraft(InboxKinds.BackupFailed, "Backup failed"));

        Assert.Equal(HttpStatusCode.NoContent, (await rig.Client.PostAsync("/api/inbox/read-all", null)).StatusCode);
        Assert.Equal(0, (await ReadAsync(await rig.Client.GetAsync("/api/inbox?view=unread"))).GetArrayLength());
        Assert.Equal(2, (await ReadAsync(await rig.Client.GetAsync("/api/inbox"))).GetArrayLength());

        Assert.Equal(HttpStatusCode.NoContent, (await rig.Client.PostAsync("/api/inbox/archive-read", null)).StatusCode);
        Assert.Equal(0, (await ReadAsync(await rig.Client.GetAsync("/api/inbox"))).GetArrayLength());
        Assert.Equal(2, (await ReadAsync(await rig.Client.GetAsync("/api/inbox?view=archived"))).GetArrayLength());
    }

    [Fact]
    public async Task A_write_pushes_an_event_so_the_client_can_refetch()
    {
        await using var rig = await Rig.StartAsync();
        await using var subscription = rig.Services.GetRequiredService<AppEventHub>().Subscribe();

        await rig.Inbox.AddAsync(new InboxItemDraft(InboxKinds.UpdateReady, "Update ready", "0.9.0", InboxKinds.RestartAction, "0.9.0"));

        Assert.True(subscription.Reader.TryRead(out var evt));
        Assert.Equal("inbox-changed", evt!.Type);
    }

    private static StringContent Json(string kind, string title, string? detail = null) =>
        new(JsonSerializer.Serialize(new { kind, title, detail }), System.Text.Encoding.UTF8, "application/json");

    [Fact]
    public async Task A_reported_row_is_stored_and_pushes_an_event()
    {
        await using var rig = await Rig.StartAsync();
        await using var subscription = rig.Services.GetRequiredService<AppEventHub>().Subscribe();

        var response = await rig.Client.PostAsync("/api/inbox", Json("restore-failed", "The restore did not finish", "Plan"));

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var all = await ReadAsync(await rig.Client.GetAsync("/api/inbox"));
        Assert.Equal(1, all.GetArrayLength());
        Assert.Equal("restore-failed", all[0].GetProperty("kind").GetString());
        Assert.Equal("Plan", all[0].GetProperty("detail").GetString());
        Assert.True(subscription.Reader.TryRead(out var evt));
        Assert.Equal("inbox-changed", evt!.Type);
    }

    [Fact]
    public async Task An_identical_unread_report_does_not_pile_up()
    {
        await using var rig = await Rig.StartAsync();

        await rig.Client.PostAsync("/api/inbox", Json("error", "Could not save"));
        var again = await rig.Client.PostAsync("/api/inbox", Json("error", "Could not save", "other"));

        Assert.Equal(HttpStatusCode.OK, again.StatusCode);
        Assert.Equal(1, (await ReadAsync(await rig.Client.GetAsync("/api/inbox"))).GetArrayLength());

        var item = (await ReadAsync(await rig.Client.GetAsync("/api/inbox")))[0];
        await rig.Client.PutAsync($"/api/inbox/{item.GetProperty("id").GetString()}/read", null);
        await rig.Client.PostAsync("/api/inbox", Json("error", "Could not save"));
        Assert.Equal(2, (await ReadAsync(await rig.Client.GetAsync("/api/inbox"))).GetArrayLength());
    }

    [Theory]
    [InlineData("backup-failed", "x")]
    [InlineData("nope", "x")]
    [InlineData("update-failed", "x")]
    [InlineData("save-lost", "x")]
    [InlineData("", "x")]
    [InlineData("error", "")]
    public async Task A_report_with_a_bad_kind_or_title_is_refused(string kind, string title)
    {
        await using var rig = await Rig.StartAsync();

        var response = await rig.Client.PostAsync("/api/inbox", Json(kind, title));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task A_report_over_the_length_limits_is_refused()
    {
        await using var rig = await Rig.StartAsync();

        Assert.Equal(HttpStatusCode.BadRequest, (await rig.Client.PostAsync("/api/inbox", Json("error", new string('a', 121)))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await rig.Client.PostAsync("/api/inbox", Json("error", "ok", new string('a', 501)))).StatusCode);
        Assert.Equal(0, (await ReadAsync(await rig.Client.GetAsync("/api/inbox"))).GetArrayLength());
    }

    [Fact]
    public async Task Concurrent_identical_reports_leave_one_row()
    {
        await using var rig = await Rig.StartAsync();

        var responses = await Task.WhenAll(Enumerable.Range(0, 8).Select(_ => rig.Client.PostAsync("/api/inbox", Json("error", "Could not save"))));

        Assert.All(responses, r => Assert.True(r.IsSuccessStatusCode));
        Assert.Equal(1, (await ReadAsync(await rig.Client.GetAsync("/api/inbox"))).GetArrayLength());
    }

    [Fact]
    public async Task A_lost_save_report_adds_a_row_that_names_no_note()
    {
        await using var rig = await Rig.StartAsync();
        var body = new StringContent("""{"noteId":"6f1c9a2b","verdict":"conflict","trigger":"shutdown"}""", System.Text.Encoding.UTF8, "application/json");

        var response = await rig.Client.PostAsync("/api/app/save-lost", body);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        var all = await ReadAsync(await rig.Client.GetAsync("/api/inbox"));
        Assert.Equal(1, all.GetArrayLength());
        Assert.Equal("save-lost", all[0].GetProperty("kind").GetString());
        Assert.Equal("conflict", all[0].GetProperty("detail").GetString());
        Assert.DoesNotContain("6f1c9a2b", all[0].GetRawText(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task An_invalid_lost_save_report_adds_no_row()
    {
        await using var rig = await Rig.StartAsync();
        var body = new StringContent("""{"noteId":"x","verdict":"lost","trigger":"shutdown"}""", System.Text.Encoding.UTF8, "application/json");

        Assert.Equal(HttpStatusCode.BadRequest, (await rig.Client.PostAsync("/api/app/save-lost", body)).StatusCode);
        Assert.Equal(0, (await ReadAsync(await rig.Client.GetAsync("/api/inbox"))).GetArrayLength());
    }
}
