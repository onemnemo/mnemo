using System.Net;
using System.Text;
using System.Text.Json;
using System.Web;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Transports.GoogleDrive;
using Xunit;
using static Mnemo.Infrastructure.Tests.Sync.DriveRig;

namespace Mnemo.Infrastructure.Tests.Sync;

/// <summary>Faults the Drive transport has to come back from without losing its index or its sign-in.</summary>
public sealed class GoogleDriveRecoveryTests
{
    private const string Walk = "GET /drive/v3/files?spaces=appDataFolder&pageSize=1000";
    private const int Piece = 1024 * 1024;

    private static readonly GoogleOAuthClient Client = new("test-client", "test-secret", "https://accounts.example/auth", "https://tokens.example/token");

    private sealed class Secrets : ISecretStore
    {
        public string? Value { get; set; }

        public Exception? SetFails { get; set; }

        public Task<string?> GetAsync(string key, CancellationToken cancellationToken) => Task.FromResult(Value);

        public Task SetAsync(string key, string value, CancellationToken cancellationToken)
        {
            if (SetFails is not null)
                throw SetFails;
            Value = value;
            return Task.CompletedTask;
        }

        public Task DeleteAsync(string key, CancellationToken cancellationToken)
        {
            Value = null;
            return Task.CompletedTask;
        }
    }

    /// <summary>Sends sign-in requests to a token endpoint and everything else to the stand-in Drive.</summary>
    private sealed class Router : HttpMessageHandler
    {
        private readonly HttpMessageInvoker _drive;

        public Router(FakeDriveHandler drive)
        {
            _drive = new HttpMessageInvoker(drive);
        }

        public bool Refuse { get; set; }

        public string? RotateTo { get; set; }

        public List<Dictionary<string, string>> Forms { get; } = new();

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            if (request.RequestUri!.Host != "tokens.example")
                return await _drive.SendAsync(request, cancellationToken);
            var form = HttpUtility.ParseQueryString(await request.Content!.ReadAsStringAsync(cancellationToken));
            Forms.Add(form.AllKeys.ToDictionary(k => k!, k => form[k]!));
            var json = Refuse
                ? JsonSerializer.Serialize(new { error = "invalid_request" })
                : JsonSerializer.Serialize(new { access_token = "access-" + Forms.Count, expires_in = 3600, refresh_token = RotateTo });
            return new HttpResponseMessage(Refuse ? HttpStatusCode.BadRequest : HttpStatusCode.OK) { Content = new StringContent(json, Encoding.UTF8, "application/json") };
        }
    }

    [Fact]
    public async Task A_sign_in_refusal_during_a_feed_read_keeps_the_cache_and_the_index()
    {
        var time = new ManualTimeProvider();
        var drive = new FakeDriveHandler();
        var router = new Router(drive);
        var http = new HttpClient(router);
        var tokens = new GoogleTokenSource(http, Client, new Secrets { Value = "refresh-1" }, time);
        var cache = new MemorySyncCacheStore();
        var transport = new GoogleDriveTransport(http, tokens, time, (_, _) => Task.CompletedTask, cache);
        drive.AddForeign("blobs/a", Bytes("a"));
        await transport.ListAsync("blobs/", null, default);
        var saved = cache.Entries.Single();

        time.Advance(TimeSpan.FromHours(2));
        router.Refuse = true;
        await Assert.ThrowsAsync<SyncTransportException>(() => transport.ListAsync("blobs/", null, default));

        Assert.Equal(saved, cache.Entries.Single());
        router.Refuse = false;
        Assert.Single(await transport.ListAsync("blobs/", null, default));
        Assert.Equal(1, drive.Count(Walk));
    }

    [Fact]
    public async Task A_rotated_refresh_token_the_store_refuses_is_kept_and_the_access_token_still_works()
    {
        var router = new Router(new FakeDriveHandler()) { RotateTo = "refresh-2" };
        var secrets = new Secrets { Value = "refresh-1", SetFails = new UnauthorizedAccessException("The store is locked.") };
        var tokens = new GoogleTokenSource(new HttpClient(router), Client, secrets, new ManualTimeProvider());

        Assert.Equal("access-1", await tokens.GetAccessTokenAsync(false, default));
        secrets.SetFails = null;
        await tokens.GetAccessTokenAsync(true, default);

        Assert.Equal("refresh-2", router.Forms[1]["refresh_token"]);
        Assert.Equal("refresh-2", secrets.Value);
    }

    [Fact]
    public async Task A_listed_file_that_keeps_answering_404_stays_listed_until_the_feed_says_otherwise()
    {
        var rig = new DriveRig();
        await rig.Transport.PutNewAsync("blobs/a", Bytes("a"), default);
        rig.Handler.FeedLag = 100;
        for (var i = 0; i < 2; i++)
            rig.Handler.FailWhen(r => r.RequestUri!.Query.Contains("alt=media", StringComparison.Ordinal), HttpStatusCode.NotFound, "notFound");

        await Assert.ThrowsAsync<SyncTransportException>(() => rig.Transport.GetAsync("blobs/a", default));

        Assert.Single(await rig.Transport.ListAsync("blobs/", null, default));
        Assert.Equal(Bytes("a"), await rig.Transport.GetAsync("blobs/a", default));
    }

    [Fact]
    public async Task A_pinned_file_a_walk_long_after_its_creation_does_not_see_is_let_go()
    {
        var rig = new DriveRig();
        await rig.Transport.PutNewAsync("blobs/p", Bytes("p"), default);
        rig.Handler.FeedLag = 100;
        await new DriveRig(rig.Handler).Transport.DeleteAsync("blobs/p", default);

        rig.Time.Advance(TimeSpan.FromMinutes(20));
        rig.Handler.FailWhen(r => r.RequestUri!.AbsolutePath == "/drive/v3/changes", HttpStatusCode.BadRequest, "invalid");

        Assert.Empty(await rig.Transport.ListAsync("blobs/", null, default));
    }

    [Fact]
    public async Task Upload_sessions_that_keep_expiring_are_a_transient_failure()
    {
        var rig = new DriveRig(chunkBytes: Piece);
        rig.Handler.SessionsExpireAtOnce = true;

        var ex = await Assert.ThrowsAsync<SyncTransportException>(() => rig.Transport.PutNewAsync("blobs/big", new byte[5 * Piece], default));

        Assert.Equal(SyncTransportFailure.Transient, ex.Failure);
    }

    [Fact]
    public async Task A_lost_reply_on_every_piece_still_finishes_because_progress_resets_the_attempts()
    {
        var rig = new DriveRig(chunkBytes: Piece);
        var big = new byte[5 * Piece];
        new Random(3).NextBytes(big);
        for (var i = 0; i < 5; i++)
        {
            var from = (long)i * Piece;
            rig.Handler.LoseReplyWhen(r => r.Method == HttpMethod.Put && r.Content?.Headers.ContentRange?.From == from);
        }

        Assert.True(await rig.Transport.PutNewAsync("blobs/big", big, default));

        Assert.Equal(big, await rig.Transport.GetAsync("blobs/big", default));
        Assert.Equal(5, rig.Delays.Count);
    }

    [Fact]
    public async Task A_cache_write_that_fails_leaves_no_temporary_file_behind()
    {
        var directory = Path.Combine(Path.GetTempPath(), "mnemo-sync-cache-" + Guid.NewGuid().ToString("N"));
        try
        {
            var store = new Mnemo.Infrastructure.Services.Sync.State.FileSyncCacheStore(directory);
            Directory.CreateDirectory(store.PathFor("k"));

            await Assert.ThrowsAnyAsync<Exception>(() => store.SetAsync("k", "value", default));

            Assert.Empty(Directory.GetFiles(directory, "*.tmp"));
        }
        finally
        {
            if (Directory.Exists(directory))
                Directory.Delete(directory, true);
        }
    }
}
