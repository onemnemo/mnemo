using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Mnemo.Host.Sync;
using Mnemo.Infrastructure.Tests.Sync;

namespace Mnemo.Host.Tests.Sync;

public sealed class SyncEndpointTests
{
    [Fact]
    public async Task The_routes_answer_with_the_status_and_refuse_with_the_code_the_page_words()
    {
        var remote = new FakeSyncStore();
        await using var rig = new SyncRig(remote);
        await rig.StartAsync();
        await using var app = await StartAsync(rig.Coordinator);
        var client = app.GetTestClient();

        var state = await client.GetFromJsonAsync<JsonElement>("/api/sync/state");
        var weak = await client.PostAsJsonAsync("/api/sync/enable", new { mode = "create", passphrase = "short" });
        var none = await client.PostAsJsonAsync("/api/sync/enable", new { mode = "join", passphrase = SyncRig.Passphrase });
        var created = await client.PostAsJsonAsync("/api/sync/enable", new { mode = "create", passphrase = SyncRig.Passphrase });
        await rig.SettleAsync();
        var now = await client.PostAsync("/api/sync/now", null);
        var nothing = await client.PostAsJsonAsync("/api/sync/resolve", new { action = "confirmDeletes" });
        var nudge = await client.PostAsJsonAsync("/api/sync/nudge", new { reason = "focus" });
        var off = await client.PostAsJsonAsync("/api/sync/off", new { signOut = false });

        Assert.Equal("needsLibrary", state.GetProperty("state").GetString());
        Assert.Equal(HttpStatusCode.BadRequest, weak.StatusCode);
        Assert.Equal("weak_passphrase", (await weak.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString());
        Assert.Equal(HttpStatusCode.Conflict, none.StatusCode);
        Assert.Equal("no_library", (await none.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString());
        Assert.Equal(HttpStatusCode.OK, created.StatusCode);
        Assert.Equal(HttpStatusCode.Accepted, now.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, nothing.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, nudge.StatusCode);
        Assert.Equal("needsLibrary", (await off.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("state").GetString());
    }

    [Fact]
    public async Task A_second_connect_answers_conflict()
    {
        await using var rig = new SyncRig(new FakeSyncStore(), signedIn: false);
        await rig.StartAsync();
        rig.Account.HoldSignIn = new TaskCompletionSource();
        await using var app = await StartAsync(rig.Coordinator);
        var client = app.GetTestClient();

        var first = await client.PostAsync("/api/sync/google/connect", null);
        var second = await client.PostAsync("/api/sync/google/connect", null);
        var cancel = await client.PostAsync("/api/sync/google/cancel", null);

        Assert.Equal(HttpStatusCode.Accepted, first.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, second.StatusCode);
        Assert.Equal("sign_in_in_progress", (await second.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString());
        Assert.Equal("off", (await cancel.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("state").GetString());
    }

    private static async Task<WebApplication> StartAsync(SyncCoordinator coordinator)
    {
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        builder.Services.AddSingleton(coordinator);
        var app = builder.Build();
        app.MapSync();
        await app.StartAsync();
        return app;
    }
}
