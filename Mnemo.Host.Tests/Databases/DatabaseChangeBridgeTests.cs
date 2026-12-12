using System.Net.Http;
using System.Text;
using Mnemo.Core.Models;
using Mnemo.Host.Databases;
using Mnemo.Host.Events;
using Mnemo.Host.Tests.Events;
using Mnemo.Infrastructure.Services.Databases.Model;
using Xunit;

namespace Mnemo.Host.Tests.Databases;

/// <summary>Database writes reach the app-events channel as one library notice for the databases scope.</summary>
public sealed class DatabaseChangeBridgeTests
{
    private static readonly TimeSpan Window = TimeSpan.FromMilliseconds(100);
    private static readonly TimeSpan Quiet = TimeSpan.FromMilliseconds(400);

    private static async Task SeedAsync(DatabaseHttpHarness h)
    {
        var record = new DatabaseRecord(
            "db-1",
            "host",
            DatabaseNames.PlacementPage,
            string.Empty,
            DatabaseSchemaCodec.DecodeProperties("""[{"id":"title","name":"Name","type":"title","config":{}}]"""),
            DatabaseSchemaCodec.DecodeViews("""[{"id":"p8w2n5qr","name":"Table","layout":"table","order":"i","filters":[],"sorts":[],"group":null,"visible":["title"],"widths":{},"openIn":"peek","ownerBlockId":null}]"""),
            default,
            default);
        var host = new Note
        {
            NoteId = "host",
            Title = "Page",
            Blocks = [new Block { Type = BlockType.Database, Payload = new DatabasePayload("db-1"), Spans = [InlineSpan.Plain(string.Empty)] }],
        };
        var created = await h.Databases.CreateAsync(record, host, [new NewRow(new Note { NoteId = "r0", Title = string.Empty })]);
        Assert.True(created.IsSuccess, created.ErrorMessage);
    }

    [Fact]
    public async Task A_burst_of_database_writes_is_one_library_notice_for_the_databases_scope()
    {
        await using var h = new DatabaseHttpHarness();
        await h.StartAsync();
        var hub = new AppEventHub();
        using var bridge = new DatabaseChangeBridge(h.Databases, hub, TimeSpan.FromMilliseconds(1500));
        await using var probe = new ChangeEventProbe(hub);

        await SeedAsync(h);
        for (var i = 0; i < 4; i++)
        {
            var response = await h.Client.PostAsync("/api/databases/db-1/rows", new StringContent("{}", Encoding.UTF8, "application/json"));
            response.EnsureSuccessStatusCode();
        }

        var (type, data) = await probe.NextAsync();
        Assert.Equal("library-changed", type);
        Assert.Equal("databases", data.GetProperty("scope").GetString());
        Assert.True(data.GetProperty("unknown").GetBoolean());
        Assert.Equal("db-1", Assert.Single(data.GetProperty("databaseIds").EnumerateArray()).GetString());
        Assert.True(await probe.StaysQuietAsync(Quiet));
    }

    [Fact]
    public async Task A_read_and_a_refused_write_say_nothing()
    {
        await using var h = new DatabaseHttpHarness();
        await h.StartAsync();
        await SeedAsync(h);
        var hub = new AppEventHub();
        using var bridge = new DatabaseChangeBridge(h.Databases, hub, Window);
        await using var probe = new ChangeEventProbe(hub);

        (await h.Client.GetAsync("/api/databases")).EnsureSuccessStatusCode();
        (await h.Client.GetAsync("/api/databases/db-1/rows")).EnsureSuccessStatusCode();
        var refused = await h.Client.PostAsync("/api/databases/ghost/rows", new StringContent("{}", Encoding.UTF8, "application/json"));
        Assert.False(refused.IsSuccessStatusCode);

        Assert.True(await probe.StaysQuietAsync(Quiet));
    }

    [Fact]
    public async Task A_disposed_bridge_stops_listening()
    {
        await using var h = new DatabaseHttpHarness();
        await h.StartAsync();
        await SeedAsync(h);
        var hub = new AppEventHub();
        var bridge = new DatabaseChangeBridge(h.Databases, hub, Window);
        await using var probe = new ChangeEventProbe(hub);
        bridge.Dispose();

        await h.Databases.UpdateAsync("db-1", d => d with { Title = "Renamed" });

        Assert.True(await probe.StaysQuietAsync(Quiet));
    }
}
