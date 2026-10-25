using System.Diagnostics;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Crypto;
using Mnemo.Infrastructure.Services.Sync.Engine;
using Mnemo.Infrastructure.Services.Sync.Secrets;
using Mnemo.Infrastructure.Services.Sync.State;
using Mnemo.Infrastructure.Services.Sync.Transports.GoogleDrive;
using Xunit;
using Xunit.Abstractions;

namespace Mnemo.Infrastructure.Tests.Sync;

/// <summary>Runs only when SYNC_LIVE_DRIVE=1. It talks to a real Google account, so it never runs in a normal test run.</summary>
public sealed class LiveDriveFactAttribute : FactAttribute
{
    public LiveDriveFactAttribute()
    {
        if (Environment.GetEnvironmentVariable("SYNC_LIVE_DRIVE") != "1")
            Skip = "Set SYNC_LIVE_DRIVE=1 to run the check against a real Google account.";
        else if (!OperatingSystem.IsWindows())
            Skip = "The live check keeps its sign-in with Windows DPAPI.";
    }
}

[System.Runtime.Versioning.SupportedOSPlatform("windows")]
public sealed class GoogleDriveLiveSmokeTests
{
    private readonly ITestOutputHelper _output;

    public GoogleDriveLiveSmokeTests(ITestOutputHelper output)
    {
        _output = output;
    }

    [LiveDriveFact]
    public async Task Two_devices_sync_through_a_real_drive_and_leave_nothing_behind()
    {
        var clientFile = Environment.GetEnvironmentVariable("SYNC_LIVE_OAUTH_FILE");
        Assert.True(clientFile is { Length: > 0 }, "Set SYNC_LIVE_OAUTH_FILE to the path of the OAuth client file.");
        var client = GoogleOAuthClient.FromFile(clientFile);
        var secretsDirectory = Path.Combine(Path.GetTempPath(), "mnemo-live-drive-" + Guid.NewGuid().ToString("N"));
        var secrets = new DpapiSecretStore(secretsDirectory);
        var http = new HttpClient { Timeout = Timeout.InfiniteTimeSpan };
        var tokens = new GoogleTokenSource(http, client, secrets, TimeProvider.System);
        GoogleDriveTransport? transport = null;
        GoogleDriveTransport? otherTransport = null;
        var ownsTheFolder = false;
        try
        {
            _output.WriteLine("Opening the browser for the Google sign-in. Choose a test account.");
            await new GoogleDesktopSignIn(tokens, client, secrets).SignInAsync(
                uri =>
                {
                    Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true });
                    return Task.CompletedTask;
                },
                default);

            transport = new GoogleDriveTransport(http, tokens);
            // A second transport with its own index so the changes feed is what carries one device's files to the other.
            otherTransport = new GoogleDriveTransport(http, tokens);
            if (Environment.GetEnvironmentVariable("SYNC_LIVE_CLEAN") == "1")
            {
                // Removes what an earlier failed run of this check left behind. Only for an account used for nothing else.
                foreach (var leftover in await transport.ListAsync("", null, default))
                {
                    _output.WriteLine("Removing leftover " + leftover.Name);
                    await transport.DeleteAsync(leftover.Name, default);
                }
            }

            var before = (await transport.ListAsync("", null, default)).Select(o => o.Name).ToHashSet(StringComparer.Ordinal);
            Assert.True(before.Count == 0, $"The app data folder already holds {before.Count} objects. Use a test account that has never run Mnemo sync, because this check deletes what it writes.");
            ownsTheFolder = true;

            var big = new byte[5 * 1024 * 1024];
            Random.Shared.NextBytes(big);
            var name = "smoke/" + Guid.NewGuid().ToString("N");
            Assert.True(await transport.PutNewAsync(name, big, default));
            Assert.False(await transport.PutNewAsync(name, big, default));
            Assert.Equal(big, await transport.GetAsync(name, default));
            _output.WriteLine("A 5 MB object went up in a resumable upload and came back identical.");

            var a = new LiveDevice("a", transport);
            var b = new LiveDevice("b", otherTransport);
            a.Rows.Put("r1", "{\"title\":\"from a\"}");
            await a.RunAsync();
            await b.RunAsync();
            Assert.Equal("{\"title\":\"from a\"}", b.Rows.Items["r1"]);
            b.Rows.Put("r2", "{\"title\":\"from b\"}");
            a.Rows.Put("r1", "{\"title\":\"from a\",\"n\":1}");
            // Drive can show a new file in the changes feed a few seconds late.
            for (var round = 0; round < 12; round++)
            {
                await a.RunAsync();
                await b.RunAsync();
                _output.WriteLine($"round {round}: a has {string.Join(",", a.Rows.Items.Keys.Order())}, b has {string.Join(",", b.Rows.Items.Keys.Order())}");
                if (a.Rows.Items.ContainsKey("r2") && a.Rows.Items["r1"] == b.Rows.Items["r1"])
                    break;
                await Task.Delay(TimeSpan.FromSeconds(5));
            }

            Assert.Equal(a.Rows.Items["r1"], b.Rows.Items["r1"]);
            Assert.Equal("{\"title\":\"from b\"}", a.Rows.Items["r2"]);
            _output.WriteLine("Two devices exchanged edits through the real Drive and agree.");
        }
        finally
        {
            if (transport is not null && otherTransport is not null && ownsTheFolder)
            {
                // The folder was empty at the start, so everything in it now was written by this check.
                // Each transport lists its own writes for certain, so the two listings together cover everything.
                var names = (await transport.ListAsync("", null, default)).Concat(await otherTransport.ListAsync("", null, default))
                    .Select(o => o.Name)
                    .ToHashSet(StringComparer.Ordinal);
                foreach (var name in names)
                    await transport.DeleteAsync(name, default);
                await Task.Delay(TimeSpan.FromSeconds(5));
                var left = (await transport.ListAsync("", null, default)).Concat(await otherTransport.ListAsync("", null, default)).ToList();
                _output.WriteLine($"{left.Count} objects left after the cleanup.");
            }
            if (Directory.Exists(secretsDirectory))
                Directory.Delete(secretsDirectory, true);
        }
    }

    private sealed class LiveDevice
    {
        private readonly string _id;
        private readonly GoogleDriveTransport _transport;
        private readonly InMemorySyncStateStore _state = new();
        private LibrarySession? _library;

        public LiveDevice(string id, GoogleDriveTransport transport)
        {
            _id = id + "-" + Guid.NewGuid().ToString("N")[..8];
            _transport = transport;
        }

        public MemoryAdapter Rows { get; } = new("row", 0);

        public async Task RunAsync()
        {
            _library ??= await LibraryTestKit.OpenOrCreateAsync(_transport, "live smoke check", 0, SyncDevice.FastKdf, default, minimumIterations: 1000);
            await new SyncEngine(_transport, _library, new[] { Rows }, _state, TimeProvider.System, _id).SyncOnceAsync(default);
        }
    }
}
