using System.Net;
using Mnemo.Sync;
using Mnemo.Sync.Transports.GoogleDrive;
using Xunit;

namespace Mnemo.Sync.Tests;

public sealed class GoogleDriveTransportTests
{
    private sealed class Rig
    {
        public Rig(FakeDriveHandler? handler = null)
        {
            Handler = handler ?? new FakeDriveHandler();
            Time = new ManualTimeProvider();
            Tokens = new FakeTokenSource();
            Delays = new List<TimeSpan>();
            Transport = new GoogleDriveTransport(
                new HttpClient(Handler) { BaseAddress = new Uri("https://www.googleapis.com") },
                Tokens,
                Time,
                (wait, _) =>
                {
                    Delays.Add(wait);
                    return Task.CompletedTask;
                });
        }

        public FakeDriveHandler Handler { get; }

        public ManualTimeProvider Time { get; }

        public FakeTokenSource Tokens { get; }

        public List<TimeSpan> Delays { get; }

        public GoogleDriveTransport Transport { get; }
    }

    private static byte[] Bytes(string text) => System.Text.Encoding.UTF8.GetBytes(text);

    [Fact]
    public async Task An_object_is_created_once_then_read_back_and_listed_in_order()
    {
        var rig = new Rig();

        Assert.True(await rig.Transport.PutNewAsync("devices/b/c/000000000001.chg", Bytes("two"), default));
        Assert.True(await rig.Transport.PutNewAsync("devices/a/c/000000000001.chg", Bytes("one"), default));
        Assert.False(await rig.Transport.PutNewAsync("devices/a/c/000000000001.chg", Bytes("again"), default));

        Assert.Equal(Bytes("one"), await rig.Transport.GetAsync("devices/a/c/000000000001.chg", default));
        var all = await rig.Transport.ListAsync("devices/", null, default);
        Assert.Equal(new[] { "devices/a/c/000000000001.chg", "devices/b/c/000000000001.chg" }, all.Select(o => o.Name));
        var after = await rig.Transport.ListAsync("devices/", "devices/a/c/000000000001.chg", default);
        Assert.Equal("devices/b/c/000000000001.chg", Assert.Single(after).Name);
        Assert.Equal(3, all[0].Size);
    }

    [Fact]
    public async Task Objects_carry_their_created_time_read_side_by_side_and_delete_in_one_pass()
    {
        var rig = new Rig();
        var names = Enumerable.Range(1, 9).Select(i => $"devices/a/c/{i:D12}.chg").ToList();
        foreach (var name in names)
            await rig.Transport.PutNewAsync(name, Bytes(name), default);

        var listed = await rig.Transport.ListAsync("devices/", null, default);
        Assert.All(listed, o => Assert.NotNull(o.Created));
        Assert.Equal(4, rig.Transport.Capabilities.MaxParallelReads);
        var read = await Task.WhenAll(names.Select(n => rig.Transport.GetAsync(n, default)));
        Assert.Equal(names, read.Select(b => System.Text.Encoding.UTF8.GetString(b)));

        await rig.Transport.DeleteManyAsync(names.Take(8).ToList(), default);

        Assert.Equal(names[8], Assert.Single(await rig.Transport.ListAsync("devices/", null, default)).Name);
        Assert.Empty(rig.Delays);
    }

    [Fact]
    public async Task A_missing_object_is_reported_as_not_found()
    {
        var rig = new Rig();

        var ex = await Assert.ThrowsAsync<SyncTransportException>(() => rig.Transport.GetAsync("blobs/none", default));

        Assert.Equal(SyncTransportFailure.NotFound, ex.Failure);
    }

    [Fact]
    public async Task Later_listings_read_the_changes_feed_instead_of_walking_every_file()
    {
        var rig = new Rig();
        rig.Handler.AddForeign("devices/x/c/000000000001.chg", Bytes("x"));
        await rig.Transport.ListAsync("devices/", null, default);
        Assert.Equal(1, rig.Handler.Count("GET /drive/v3/files?"));

        rig.Handler.AddForeign("devices/y/c/000000000001.chg", Bytes("y"));
        rig.Time.Advance(TimeSpan.FromSeconds(5));
        var listed = await rig.Transport.ListAsync("devices/", null, default);

        Assert.Equal(2, listed.Count);
        Assert.Equal(1, rig.Handler.Count("GET /drive/v3/files?"));
        Assert.Equal(1, rig.Handler.Count("GET /drive/v3/changes?"));
    }

    [Fact]
    public async Task A_delete_in_the_feed_removes_the_name_from_listings()
    {
        var rig = new Rig();
        await rig.Transport.PutNewAsync("blobs/one", Bytes("1"), default);
        var other = new Rig(rig.Handler);
        await other.Transport.ListAsync("blobs/", null, default);

        await rig.Transport.DeleteAsync("blobs/one", default);
        other.Time.Advance(TimeSpan.FromSeconds(5));

        Assert.Empty(await other.Transport.ListAsync("blobs/", null, default));
    }

    [Fact]
    public async Task The_feed_is_read_across_pages()
    {
        var rig = new Rig();
        await rig.Transport.ListAsync("devices/", null, default);
        rig.Handler.PageSize = 2;
        for (var i = 0; i < 5; i++)
            rig.Handler.AddForeign($"devices/z/c/{i:D12}.chg", Bytes("z"));
        rig.Time.Advance(TimeSpan.FromSeconds(5));

        Assert.Equal(5, (await rig.Transport.ListAsync("devices/", null, default)).Count);
    }

    [Fact]
    public async Task A_large_first_listing_is_read_across_pages()
    {
        var handler = new FakeDriveHandler { PageSize = 3 };
        for (var i = 0; i < 8; i++)
            handler.AddForeign($"blobs/{i}", Bytes("b"));
        var rig = new Rig(handler);

        Assert.Equal(8, (await rig.Transport.ListAsync("blobs/", null, default)).Count);
    }

    [Fact]
    public async Task A_page_token_Drive_no_longer_knows_rebuilds_the_index()
    {
        var rig = new Rig();
        await rig.Transport.ListAsync("devices/", null, default);
        rig.Handler.AddForeign("devices/q/c/000000000001.chg", Bytes("q"));
        rig.Handler.Fail(1, HttpStatusCode.BadRequest, "invalid");
        rig.Time.Advance(TimeSpan.FromSeconds(5));

        Assert.Single(await rig.Transport.ListAsync("devices/", null, default));
        Assert.Equal(2, rig.Handler.Count("GET /drive/v3/files?"));
    }

    [Fact]
    public async Task Duplicate_names_count_as_one_and_the_oldest_is_read()
    {
        var rig = new Rig();
        rig.Handler.AddForeign("blobs/dup", Bytes("old"));
        rig.Handler.AddForeign("blobs/dup", Bytes("new"));

        Assert.Single(await rig.Transport.ListAsync("blobs/", null, default));
        Assert.Equal(Bytes("old"), await rig.Transport.GetAsync("blobs/dup", default));
        Assert.False(await rig.Transport.PutNewAsync("blobs/dup", Bytes("x"), default));
    }

    [Fact]
    public async Task A_create_that_loses_a_race_removes_its_own_copy()
    {
        var rig = new Rig();
        long older = 0;
        rig.Handler.OnCreated = created => older = rig.Handler.AddForeign(created.Name, Bytes("other"), created.Created - 1).Created;

        Assert.False(await rig.Transport.PutNewAsync("blobs/race", Bytes("mine"), default));

        var left = Assert.Single(rig.Handler.Live, f => f.Name == "blobs/race");
        Assert.Equal(older, left.Created);
    }

    [Fact]
    public async Task A_name_with_a_quote_is_escaped_in_the_lookup()
    {
        var rig = new Rig();

        Assert.True(await rig.Transport.PutNewAsync("blobs/it's", Bytes("q"), default));
        Assert.False(await rig.Transport.PutNewAsync("blobs/it's", Bytes("q"), default));
        Assert.Equal("'a\\'b\\\\c'", DriveApi.Quote("a'b\\c"));
    }

    [Fact]
    public async Task A_big_object_goes_up_in_a_resumable_session()
    {
        var rig = new Rig();
        var big = new byte[5 * 1024 * 1024];
        big[^1] = 7;

        Assert.True(await rig.Transport.PutNewAsync("blobs/big", big, default));

        Assert.Equal(big, await rig.Transport.GetAsync("blobs/big", default));
        Assert.Equal(1, rig.Handler.Count("uploadType=resumable"));
    }

    [Fact]
    public async Task A_rate_limit_waits_the_time_Drive_asks_for_then_succeeds()
    {
        var rig = new Rig();
        rig.Handler.Fail(2, HttpStatusCode.TooManyRequests, "rateLimitExceeded", TimeSpan.FromSeconds(3));

        Assert.True(await rig.Transport.PutNewAsync("blobs/a", Bytes("a"), default));

        Assert.Equal(new[] { TimeSpan.FromSeconds(3), TimeSpan.FromSeconds(3) }, rig.Delays);
    }

    [Fact]
    public async Task A_forbidden_rate_limit_is_retried_with_a_growing_wait()
    {
        var rig = new Rig();
        rig.Handler.Fail(2, HttpStatusCode.Forbidden, "userRateLimitExceeded");

        Assert.True(await rig.Transport.PutNewAsync("blobs/a", Bytes("a"), default));

        Assert.Equal(2, rig.Delays.Count);
        Assert.True(rig.Delays[1] > rig.Delays[0]);
    }

    [Fact]
    public async Task Server_errors_retry_and_then_give_up_as_transient()
    {
        var rig = new Rig();
        rig.Handler.Fail(10, HttpStatusCode.ServiceUnavailable);

        var ex = await Assert.ThrowsAsync<SyncTransportException>(() => rig.Transport.ListAsync("devices/", null, default));

        Assert.Equal(SyncTransportFailure.Transient, ex.Failure);
        Assert.Equal(4, rig.Delays.Count);
    }

    [Fact]
    public async Task Exhausted_rate_limit_retries_report_the_wait_to_the_engine()
    {
        var rig = new Rig();
        rig.Handler.Fail(10, HttpStatusCode.TooManyRequests, "rateLimitExceeded", TimeSpan.FromSeconds(7));

        var ex = await Assert.ThrowsAsync<SyncTransportException>(() => rig.Transport.ListAsync("devices/", null, default));

        Assert.Equal(SyncTransportFailure.RateLimited, ex.Failure);
        Assert.Equal(TimeSpan.FromSeconds(7), ex.RetryAfter);
    }

    [Fact]
    public async Task A_full_drive_is_reported_and_not_retried()
    {
        var rig = new Rig();
        await rig.Transport.ListAsync("devices/", null, default);
        rig.Handler.FailWhen(r => r.Method == HttpMethod.Post, HttpStatusCode.Forbidden, "storageQuotaExceeded");

        var ex = await Assert.ThrowsAsync<SyncTransportException>(() => rig.Transport.PutNewAsync("blobs/a", Bytes("a"), default));

        Assert.Equal(SyncTransportFailure.QuotaExceeded, ex.Failure);
        Assert.Empty(rig.Delays);
    }

    [Fact]
    public async Task A_401_refreshes_the_token_once_and_retries()
    {
        var rig = new Rig();
        rig.Handler.Fail(1, HttpStatusCode.Unauthorized);

        await rig.Transport.ListAsync("devices/", null, default);

        Assert.Equal(1, rig.Tokens.Refreshes);
    }

    [Fact]
    public async Task A_401_after_a_refresh_is_reported_as_unauthorized()
    {
        var rig = new Rig();
        rig.Handler.Fail(3, HttpStatusCode.Unauthorized);

        var ex = await Assert.ThrowsAsync<SyncTransportException>(() => rig.Transport.ListAsync("devices/", null, default));

        Assert.Equal(SyncTransportFailure.Unauthorized, ex.Failure);
        Assert.Equal(1, rig.Tokens.Refreshes);
    }

    [Fact]
    public async Task A_403_that_is_not_a_limit_means_the_app_is_not_allowed()
    {
        var rig = new Rig();
        rig.Handler.Fail(1, HttpStatusCode.Forbidden, "insufficientPermissions");

        var ex = await Assert.ThrowsAsync<SyncTransportException>(() => rig.Transport.ListAsync("devices/", null, default));

        Assert.Equal(SyncTransportFailure.Unauthorized, ex.Failure);
    }

    [Fact]
    public async Task A_create_whose_reply_is_lost_meets_its_own_file_instead_of_making_a_second()
    {
        var rig = new Rig();
        var lost = false;
        rig.Handler.OnCreated = _ =>
        {
            if (lost)
                return;
            lost = true;
            throw new HttpRequestException("The reply was lost.");
        };

        Assert.True(await rig.Transport.PutNewAsync("library/00000001.json", Bytes("header"), default));

        Assert.Single(rig.Handler.Live);
        Assert.Equal(Bytes("header"), await rig.Transport.GetAsync("library/00000001.json", default));
    }

    [Fact]
    public async Task A_feed_that_fails_with_a_server_error_keeps_the_index()
    {
        var rig = new Rig();
        await rig.Transport.ListAsync("devices/", null, default);
        rig.Handler.Fail(10, HttpStatusCode.ServiceUnavailable);
        rig.Time.Advance(TimeSpan.FromSeconds(5));

        await Assert.ThrowsAsync<SyncTransportException>(() => rig.Transport.ListAsync("devices/", null, default));

        Assert.Equal(1, rig.Handler.Count("GET /drive/v3/files?"));
    }

    [Fact]
    public async Task The_refreshed_token_is_the_one_used_after_a_401()
    {
        var rig = new Rig();
        rig.Handler.Fail(1, HttpStatusCode.Unauthorized);

        await rig.Transport.ListAsync("devices/", null, default);

        Assert.Equal("test-token-0", rig.Handler.Tokens[0]);
        Assert.All(rig.Handler.Tokens.Skip(1), t => Assert.Equal("test-token-1", t));
    }

    [Fact]
    public async Task A_403_for_a_disabled_api_is_a_setup_problem_and_not_retried()
    {
        var rig = new Rig();
        rig.Handler.Fail(1, HttpStatusCode.Forbidden, "accessNotConfigured");

        var ex = await Assert.ThrowsAsync<SyncTransportException>(() => rig.Transport.ListAsync("devices/", null, default));

        Assert.Equal(SyncTransportFailure.Transient, ex.Failure);
        Assert.Empty(rig.Delays);
    }

    [Fact]
    public async Task An_object_Drive_refuses_as_too_large_is_reported_apart_from_a_full_drive()
    {
        var rig = new Rig();
        await rig.Transport.ListAsync("devices/", null, default);
        rig.Handler.FailWhen(r => r.Method == HttpMethod.Post, HttpStatusCode.RequestEntityTooLarge);

        var ex = await Assert.ThrowsAsync<SyncTransportException>(() => rig.Transport.PutNewAsync("blobs/a", Bytes("a"), default));

        Assert.Equal(SyncTransportFailure.TooLarge, ex.Failure);
    }

    [Fact]
    public async Task A_reset_forgets_every_name_so_another_account_starts_clean()
    {
        var rig = new Rig();
        await rig.Transport.PutNewAsync("devices/a/c/000000000001.chg", Bytes("one"), default);
        Assert.Single(await rig.Transport.ListAsync("devices/", null, default));

        await rig.Transport.ResetAsync();
        rig.Handler.Clear();

        Assert.Empty(await rig.Transport.ListAsync("devices/", null, default));
        Assert.True(await rig.Transport.PutNewAsync("devices/a/c/000000000001.chg", Bytes("two"), default));
    }

    [Fact]
    public async Task An_answer_that_is_not_json_is_a_transient_failure()
    {
        var rig = new Rig(new FakeDriveHandler { NotJson = true });

        var ex = await Assert.ThrowsAsync<SyncTransportException>(() => rig.Transport.ListAsync("devices/", null, default));

        Assert.Equal(SyncTransportFailure.Transient, ex.Failure);
    }
}
