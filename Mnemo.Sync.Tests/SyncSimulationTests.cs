using System.Text.Json.Nodes;
using Mnemo.Sync;
using Xunit;

namespace Mnemo.Sync.Tests;

/// <summary>
/// Random offline edits on several devices with dropped replies and lagging listings. After the
/// devices settle they must hold identical state, and no block anyone added may be missing.
/// Set SYNC_SEEDS to run more seeds, the default keeps a normal run fast.
/// </summary>
public sealed class SyncSimulationTests
{
    private static int SeedCount =>
        int.TryParse(Environment.GetEnvironmentVariable("SYNC_SEEDS"), out var n) && n > 0 ? n : 20;

    public static IEnumerable<object[]> Seeds() => Enumerable.Range(1, SeedCount).Select(s => new object[] { s });

    [Theory]
    [MemberData(nameof(Seeds))]
    public Task Devices_converge_and_keep_every_added_block(int seed) => RunSeedAsync(seed, _ => null);

    /// <summary>
    /// The same simulation with snapshots written every few changesets, old changesets deleted
    /// after a minute, reads in parallel, and a device that joins halfway through.
    /// </summary>
    [Theory]
    [MemberData(nameof(Seeds))]
    public Task Devices_converge_with_snapshots_and_cleanup(int seed) => RunSeedAsync(seed, _ => null, snapshots: true);

    /// <summary>The same simulation with every device keeping its state in its own SQLite file.</summary>
    [Theory]
    [InlineData(3)]
    [InlineData(11)]
    [InlineData(29)]
    public async Task Devices_converge_with_state_kept_in_sqlite(int seed)
    {
        var dir = Path.Combine(Path.GetTempPath(), "mnemo_sync_sim_" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        try
        {
            await RunSeedAsync(seed, i => new Mnemo.Sync.State.SqliteSyncStateStore(Path.Combine(dir, $"d{i}.db")));
        }
        finally
        {
            Directory.Delete(dir, recursive: true);
        }
    }

    private static async Task RunSeedAsync(int seed, Func<int, Mnemo.Sync.State.ISyncStateStore?> stores, bool snapshots = false)
    {
        var random = new Random(seed);
        var remote = new FakeSyncStore();
        var time = new ManualTimeProvider();
        var devices = Enumerable.Range(0, 2 + random.Next(3)).Select(i => new SyncDevice("d" + i, remote, time, 1, stores(i))).ToList();
        var options = new Mnemo.Sync.Engine.SyncOptions
        {
            SnapshotEvery = 3,
            JoinFromSnapshotsAbove = 4,
            KeepChangesetsFor = TimeSpan.FromMinutes(1),
            QuietDeviceAfter = TimeSpan.FromMinutes(10),
        };
        void Prepare(SyncDevice device)
        {
            device.Options = options;
            device.Transport.MaxParallelReads = 1 + random.Next(4);
        }
        if (snapshots)
        {
            remote.Clock = time.GetUtcNow;
            devices.ForEach(Prepare);
        }
        var added = new HashSet<string>();
        var edited = new HashSet<string>();
        var counter = 0;

        devices[0].Rows.Put("p", "{}");
        devices[0].Docs.Put("doc", Doc());
        await SyncDevice.SettleAsync(devices);

        for (var step = 0; step < 60; step++)
        {
            if (snapshots && step == 30)
            {
                var late = new SyncDevice("late", remote, time);
                Prepare(late);
                await late.RunAsync();
                devices.Add(late);
            }
            var device = devices[random.Next(devices.Count)];
            time.Advance(TimeSpan.FromSeconds(random.Next(1, 30)));
            switch (random.Next(6))
            {
                case 0:
                case 1:
                    var text = "t" + ++counter;
                    AddBlock(device, text);
                    added.Add(text);
                    break;
                case 2:
                    EditExistingBlock(device, random, "e" + ++counter, edited);
                    break;
                case 3:
                    device.Rows.Put("p", "{\"v\":" + random.Next(1000) + ",\"who\":\"" + device.Id + "\"}");
                    break;
                default:
                    device.Transport.ListLag = random.Next(3);
                    device.Transport.LoseNextPutReply = random.Next(5) == 0;
                    try
                    {
                        await device.RunAsync();
                    }
                    catch (SyncTransportException)
                    {
                    }
                    break;
            }
        }

        foreach (var device in devices)
        {
            device.Transport.ListLag = 0;
            device.Transport.LoseNextPutReply = false;
        }
        await SyncDevice.SettleAsync(devices);

        var expected = devices[0].Snapshot();
        foreach (var device in devices)
        {
            if (device.Snapshot() != expected)
            {
                var lines = new List<string>();
                foreach (var d in devices)
                    lines.Add(await d.DescribeAsync());
                Assert.Fail($"Devices differ (seed {seed}):" + Environment.NewLine + string.Join(Environment.NewLine, lines));
            }
        }

        var final = JsonNode.Parse(devices[0].Docs.Items["doc"])!["blocks"]!.AsArray()
            .Select(b => b!["text"]!.GetValue<string>())
            .ToHashSet();
        foreach (var text in added)
        {
            // A block may have been edited later by a device that saw it, which is a legitimate replacement.
            Assert.True(final.Contains(text) || edited.Contains(text), $"Block {text} vanished (seed {seed}).");
        }
    }

    private static string Doc(params (string Id, string Text)[] blocks) =>
        new JsonObject
        {
            ["blocks"] = new JsonArray(blocks.Select(b => (JsonNode)new JsonObject { ["id"] = b.Id, ["text"] = b.Text }).ToArray()),
        }.ToJsonString();

    private static void AddBlock(SyncDevice device, string text)
    {
        var doc = JsonNode.Parse(device.Docs.Items["doc"])!.AsObject();
        doc["blocks"]!.AsArray().Add(new JsonObject { ["id"] = "b-" + text, ["text"] = text });
        device.Docs.Put("doc", doc.ToJsonString());
    }

    private static void EditExistingBlock(SyncDevice device, Random random, string newText, HashSet<string> edited)
    {
        var doc = JsonNode.Parse(device.Docs.Items["doc"])!.AsObject();
        var blocks = doc["blocks"]!.AsArray();
        if (blocks.Count == 0)
            return;
        var block = blocks[random.Next(blocks.Count)]!.AsObject();
        var old = block["text"]!.GetValue<string>();
        edited.Add(old);
        block["text"] = newText;
        device.Docs.Put("doc", doc.ToJsonString());
    }
}
