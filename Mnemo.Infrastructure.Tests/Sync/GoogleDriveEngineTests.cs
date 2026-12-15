using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Crypto;
using Mnemo.Infrastructure.Services.Sync.Engine;
using Mnemo.Infrastructure.Services.Sync.State;
using Mnemo.Infrastructure.Services.Sync.Transports.GoogleDrive;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Sync;

/// <summary>The sync engine on top of the Drive transport, against the stand-in Drive.</summary>
public sealed class GoogleDriveEngineTests
{
    private sealed class DriveDevice
    {
        private readonly ManualTimeProvider _time;
        private readonly string _id;
        private LibrarySession? _library;

        public DriveDevice(string id, FakeDriveHandler drive, ManualTimeProvider time)
        {
            _id = id;
            _time = time;
            Transport = new GoogleDriveTransport(new HttpClient(drive), new FakeTokenSource(), time, (_, _) => Task.CompletedTask);
        }

        public GoogleDriveTransport Transport { get; }

        public MemoryAdapter Rows { get; } = new("row", 0);

        public InMemorySyncStateStore State { get; } = new();

        public async Task<SyncRunResult> RunAsync()
        {
            _time.Advance(TimeSpan.FromSeconds(5));
            _library ??= await LibrarySession.OpenOrCreateAsync(Transport, SyncDevice.Passphrase, 0, SyncDevice.FastKdf, default, minimumIterations: 1000);
            return await new SyncEngine(Transport, _library, new[] { Rows }, State, _time, _id).SyncOnceAsync(default);
        }
    }

    [Fact]
    public async Task Two_devices_exchange_edits_through_drive_and_agree()
    {
        var drive = new FakeDriveHandler();
        var time = new ManualTimeProvider();
        var a = new DriveDevice("a", drive, time);
        var b = new DriveDevice("b", drive, time);
        a.Rows.Put("r1", "{\"title\":\"one\"}");
        await a.RunAsync();
        await b.RunAsync();
        Assert.Equal("{\"title\":\"one\"}", b.Rows.Items["r1"]);

        a.Rows.Put("r1", "{\"title\":\"one\",\"a\":1}");
        b.Rows.Put("r1", "{\"title\":\"one\",\"b\":2}");
        for (var round = 0; round < 3; round++)
        {
            await a.RunAsync();
            await b.RunAsync();
        }

        Assert.Equal(a.Rows.Items["r1"], b.Rows.Items["r1"]);
        Assert.Contains("\"a\":1", a.Rows.Items["r1"], StringComparison.Ordinal);
        Assert.Contains("\"b\":2", a.Rows.Items["r1"], StringComparison.Ordinal);
    }

    [Fact]
    public async Task Nothing_the_store_holds_is_readable_without_the_passphrase()
    {
        var drive = new FakeDriveHandler();
        var a = new DriveDevice("a", drive, new ManualTimeProvider());
        a.Rows.Put("r1", "{\"secret\":\"needle-in-a-haystack\"}");
        await a.RunAsync();

        foreach (var file in drive.Live.Where(f => !f.Name.StartsWith("library/", StringComparison.Ordinal)))
            Assert.DoesNotContain("needle", System.Text.Encoding.UTF8.GetString(file.Content), StringComparison.Ordinal);
    }

    [Fact]
    public async Task A_create_whose_reply_is_lost_does_not_leave_a_second_copy()
    {
        var drive = new FakeDriveHandler();
        var a = new DriveDevice("a", drive, new ManualTimeProvider());
        var b = new DriveDevice("b", drive, new ManualTimeProvider());
        a.Rows.Put("r1", "{\"n\":1}");
        await a.RunAsync();
        a.Rows.Put("r2", "{\"n\":2}");
        var lost = false;
        drive.OnCreated = _ =>
        {
            if (lost)
                return;
            lost = true;
            throw new HttpRequestException("The reply was lost.");
        };

        await a.RunAsync();
        await b.RunAsync();

        Assert.Equal("{\"n\":2}", b.Rows.Items["r2"]);
        Assert.Equal(drive.Live.Count, drive.Live.Select(f => f.Name).Distinct().Count());
    }
}
