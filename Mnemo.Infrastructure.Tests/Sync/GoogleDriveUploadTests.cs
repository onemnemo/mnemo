using System.Net;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Transports.GoogleDrive;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Sync;

/// <summary>Resumable uploads, waits Drive asks for, and a token endpoint that blips.</summary>
public sealed class GoogleDriveUploadTests
{
    private const int Piece = 1024 * 1024;

    private static byte[] Big()
    {
        var big = new byte[5 * Piece];
        new Random(7).NextBytes(big);
        return big;
    }

    private static bool IsPiece(HttpRequestMessage request, long from) =>
        request.Method == HttpMethod.Put
        && request.RequestUri!.AbsolutePath.StartsWith("/upload/session/", StringComparison.Ordinal)
        && request.Content?.Headers.ContentRange?.From == from;

    [Fact]
    public async Task A_big_upload_goes_up_in_pieces()
    {
        var rig = new DriveRig(chunkBytes: Piece);
        var big = Big();

        Assert.True(await rig.Transport.PutNewAsync("blobs/big", big, default));

        Assert.Equal(big, await rig.Transport.GetAsync("blobs/big", default));
        Assert.Equal(5, rig.Handler.Count("PUT /upload/session/"));
        Assert.Equal(big.Length, rig.Handler.SessionBytes);
    }

    [Fact]
    public async Task A_lost_reply_mid_upload_asks_the_session_and_goes_on_from_there()
    {
        var rig = new DriveRig(chunkBytes: Piece);
        var big = Big();
        rig.Handler.LoseReplyWhen(r => IsPiece(r, 2 * Piece));

        Assert.True(await rig.Transport.PutNewAsync("blobs/big", big, default));

        Assert.Equal(big, await rig.Transport.GetAsync("blobs/big", default));
        Assert.Equal(big.Length, rig.Handler.SessionBytes);
        Assert.Equal(1, rig.Handler.Count("uploadType=resumable"));
        Assert.Single(rig.Delays);
    }

    [Fact]
    public async Task A_failed_piece_the_session_never_got_is_sent_again()
    {
        var rig = new DriveRig(chunkBytes: Piece);
        var big = Big();
        rig.Handler.FailWhen(r => IsPiece(r, 3 * Piece), HttpStatusCode.BadGateway);

        Assert.True(await rig.Transport.PutNewAsync("blobs/big", big, default));

        Assert.Equal(big, await rig.Transport.GetAsync("blobs/big", default));
        Assert.Equal(big.Length, rig.Handler.SessionBytes);
    }

    [Fact]
    public async Task An_expired_session_starts_over_in_a_new_one_without_a_second_copy()
    {
        var rig = new DriveRig(chunkBytes: Piece);
        var big = Big();
        rig.Handler.LoseReplyWhen(r =>
        {
            if (!IsPiece(r, Piece))
                return false;
            rig.Handler.ExpireSessions();
            return true;
        });

        Assert.True(await rig.Transport.PutNewAsync("blobs/big", big, default));

        Assert.Equal(big, await rig.Transport.GetAsync("blobs/big", default));
        Assert.Equal(2, rig.Handler.Count("uploadType=resumable"));
        Assert.Single(rig.Handler.Live);
    }

    [Fact]
    public async Task A_finished_upload_whose_last_reply_was_lost_reads_the_file_from_the_session()
    {
        var rig = new DriveRig(chunkBytes: Piece);
        var big = Big();
        rig.Handler.LoseReplyWhen(r => IsPiece(r, 4 * Piece));

        Assert.True(await rig.Transport.PutNewAsync("blobs/big", big, default));

        Assert.Single(rig.Handler.Live);
        Assert.Equal(big, await rig.Transport.GetAsync("blobs/big", default));
    }

    [Fact]
    public async Task A_wait_longer_than_a_minute_is_honoured_as_asked()
    {
        var rig = new DriveRig();
        rig.Handler.Fail(1, HttpStatusCode.TooManyRequests, "rateLimitExceeded", TimeSpan.FromSeconds(90));

        await rig.Transport.ListAsync("devices/", null, default);

        Assert.Equal(new[] { TimeSpan.FromSeconds(90) }, rig.Delays);
    }

    [Fact]
    public async Task A_wait_past_the_budget_goes_back_to_the_engine_instead_of_holding_the_run()
    {
        var rig = new DriveRig();
        rig.Handler.Fail(1, HttpStatusCode.TooManyRequests, "rateLimitExceeded", TimeSpan.FromMinutes(10));

        var ex = await Assert.ThrowsAsync<SyncTransportException>(() => rig.Transport.ListAsync("devices/", null, default));

        Assert.Equal(SyncTransportFailure.RateLimited, ex.Failure);
        Assert.Equal(TimeSpan.FromMinutes(10), ex.RetryAfter);
        Assert.Empty(rig.Delays);
    }

    [Fact]
    public async Task Waits_across_retries_stop_at_the_budget()
    {
        var rig = new DriveRig();
        rig.Handler.Fail(4, HttpStatusCode.TooManyRequests, "rateLimitExceeded", TimeSpan.FromMinutes(2));

        await Assert.ThrowsAsync<SyncTransportException>(() => rig.Transport.ListAsync("devices/", null, default));

        Assert.Equal(new[] { TimeSpan.FromMinutes(2), TimeSpan.FromMinutes(2) }, rig.Delays);
        Assert.True(rig.Delays.Aggregate(TimeSpan.Zero, (a, b) => a + b) <= DriveApi.MaxTotalWait);
    }

    [Fact]
    public async Task A_token_endpoint_that_blips_is_retried_with_the_backoff()
    {
        var rig = new DriveRig();
        rig.Tokens.Failures = 2;

        await rig.Transport.ListAsync("devices/", null, default);

        Assert.Equal(2, rig.Delays.Count);
    }
}
