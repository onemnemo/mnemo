using Mnemo.Infrastructure.Services.Sync.Engine;

namespace Mnemo.Infrastructure.Tests.Sync;

public sealed class SyncBackoffTests
{
    [Fact]
    public void Waits_double_from_thirty_seconds_up_to_thirty_minutes()
    {
        var backoff = new SyncBackoff(() => 0.5);

        var waits = Enumerable.Range(0, 9).Select(_ => backoff.Fail()).ToList();

        Assert.Equal(
            new[] { 0.5, 1, 2, 4, 8, 16, 30, 30, 30 }.Select(TimeSpan.FromMinutes),
            waits);
    }

    [Fact]
    public void Each_wait_is_spread_by_at_most_a_fifth()
    {
        Assert.Equal(TimeSpan.FromSeconds(24), new SyncBackoff(() => 0).Fail());
        Assert.True(new SyncBackoff(() => 0.999999).Fail() < TimeSpan.FromSeconds(36));
    }

    [Fact]
    public void A_longer_wait_the_cloud_asked_for_wins_and_a_shorter_one_does_not()
    {
        var backoff = new SyncBackoff(() => 0.5);

        Assert.Equal(TimeSpan.FromMinutes(5), backoff.Fail(TimeSpan.FromMinutes(5)));
        Assert.Equal(TimeSpan.FromMinutes(1), backoff.Fail(TimeSpan.FromSeconds(1)));
    }

    [Fact]
    public void Neither_the_spread_nor_the_cloud_can_push_a_wait_past_the_cap()
    {
        var spread = new SyncBackoff(() => 0.999999);
        for (var i = 0; i < 6; i++)
            spread.Fail();

        Assert.Equal(SyncBackoff.Cap, spread.Fail());
        Assert.Equal(SyncBackoff.Cap, new SyncBackoff(() => 0.5).Fail(TimeSpan.FromDays(3)));
    }

    [Fact]
    public void A_success_starts_the_waits_over()
    {
        var backoff = new SyncBackoff(() => 0.5);
        backoff.Fail();
        backoff.Fail();

        backoff.Reset();

        Assert.Equal(0, backoff.Failures);
        Assert.Equal(TimeSpan.FromSeconds(30), backoff.Fail());
    }
}
