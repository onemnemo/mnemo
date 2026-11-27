using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Inbox;
using Mnemo.Infrastructure.Services.Inbox;
using Mnemo.Infrastructure.Tests.Widgets;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Inbox;

public sealed class InboxServiceTests : IAsyncLifetime
{
    private readonly string _path = Path.Combine(Path.GetTempPath(), $"mnemo_inbox_{Guid.NewGuid():N}.db");
    private readonly Clock _time = new(new DateTimeOffset(2026, 11, 16, 12, 0, 0, TimeSpan.Zero));
    private InboxStore _store = null!;
    private InboxService _inbox = null!;

    public Task InitializeAsync()
    {
        _store = new InboxStore(new TestLogger(), _path);
        _inbox = new InboxService(_store, _time);
        return Task.CompletedTask;
    }

    public async Task DisposeAsync()
    {
        await _store.DisposeAsync();
        SqliteTestPools.ClearPoolFor(_path);
        foreach (var suffix in new[] { string.Empty, "-wal", "-shm" })
        {
            try
            {
                File.Delete(_path + suffix);
            }
            catch (IOException)
            {
            }
        }
    }

    private async Task<InboxItem> AddAsync(string kind, string title = "Title")
    {
        _time.Advance(TimeSpan.FromMinutes(1));
        return await _inbox.AddAsync(new InboxItemDraft(kind, title, "detail", "restart", "1.2.3"));
    }

    [Fact]
    public async Task A_new_item_is_unread_and_lists_newest_first()
    {
        var first = await AddAsync("update-ready", "first");
        var second = await AddAsync("backup-failed", "second");

        var all = await _inbox.ListAsync(InboxView.All);

        Assert.Equal([second.Id, first.Id], all.Select(item => item.Id));
        Assert.All(all, item => Assert.Null(item.ReadAt));
        Assert.Equal("restart", all[1].Action);
        Assert.Equal("1.2.3", all[1].ActionArg);
    }

    [Fact]
    public async Task Marking_read_moves_an_item_out_of_the_unread_view_and_keeps_it_in_all()
    {
        var item = await AddAsync("update-ready");

        Assert.True(await _inbox.MarkReadAsync(item.Id));

        Assert.Empty(await _inbox.ListAsync(InboxView.Unread));
        var all = await _inbox.ListAsync(InboxView.All);
        Assert.NotNull(all.Single().ReadAt);
    }

    [Fact]
    public async Task Archiving_removes_an_item_from_all_and_counts_it_as_read()
    {
        var item = await AddAsync("import-failed");

        Assert.True(await _inbox.ArchiveAsync(item.Id));

        Assert.Empty(await _inbox.ListAsync(InboxView.All));
        var archived = (await _inbox.ListAsync(InboxView.Archived)).Single();
        Assert.NotNull(archived.ArchivedAt);
        Assert.NotNull(archived.ReadAt);
    }

    [Fact]
    public async Task An_unknown_id_changes_nothing()
    {
        Assert.False(await _inbox.MarkReadAsync("nope"));
        Assert.False(await _inbox.ArchiveAsync("nope"));
    }

    [Fact]
    public async Task Mark_all_read_and_archive_read_work_on_live_items_only()
    {
        var a = await AddAsync("update-ready");
        await AddAsync("backup-failed");
        await _inbox.MarkReadAsync(a.Id);

        await _inbox.ArchiveReadAsync();
        var remaining = await _inbox.ListAsync(InboxView.All);
        Assert.Single(remaining);
        Assert.Equal("backup-failed", remaining[0].Kind);

        await _inbox.MarkAllReadAsync();
        Assert.Empty(await _inbox.ListAsync(InboxView.Unread));
        Assert.Single(await _inbox.ListAsync(InboxView.All));
        Assert.Single(await _inbox.ListAsync(InboxView.Archived));
    }

    [Fact]
    public async Task Resolving_a_kind_archives_only_that_kind()
    {
        await AddAsync("update-ready");
        await AddAsync("update-ready");
        await AddAsync("backup-failed");

        Assert.Equal(2, await _inbox.ResolveKindAsync("update-ready"));

        Assert.Equal(["backup-failed"], (await _inbox.ListAsync(InboxView.All)).Select(item => item.Kind));
        Assert.Equal(2, (await _inbox.ListAsync(InboxView.Archived)).Count);
    }

    [Fact]
    public async Task Archived_items_are_purged_after_ninety_days()
    {
        var old = await AddAsync("backup-failed");
        var recent = await AddAsync("import-failed");
        await _inbox.ArchiveAsync(old.Id);
        _time.Advance(TimeSpan.FromDays(89));
        await _inbox.ArchiveAsync(recent.Id);

        Assert.Equal(2, (await _inbox.ListAsync(InboxView.Archived)).Count);

        _time.Advance(TimeSpan.FromDays(2));
        Assert.Equal(2, (await _inbox.ListAsync(InboxView.Archived)).Count);

        var nextRun = new InboxService(_store, _time);
        var archived = await nextRun.ListAsync(InboxView.Archived);

        Assert.Equal([recent.Id], archived.Select(item => item.Id));
    }

    [Fact]
    public async Task A_live_item_is_never_purged_however_old()
    {
        await AddAsync("update-ready");
        _time.Advance(TimeSpan.FromDays(400));

        Assert.Single(await _inbox.ListAsync(InboxView.All));
    }

    [Fact]
    public async Task Changed_is_raised_by_a_write_and_not_by_a_miss()
    {
        var raised = 0;
        _inbox.Changed += () => raised++;

        var item = await AddAsync("update-ready");
        await _inbox.MarkReadAsync(item.Id);
        await _inbox.MarkReadAsync("nope");

        Assert.Equal(2, raised);
    }

    [Fact]
    public async Task Marking_or_archiving_a_row_that_is_already_so_raises_nothing()
    {
        var item = await _inbox.AddAsync(new InboxItemDraft("backup-failed", "Backup failed"));
        await _inbox.MarkReadAsync(item.Id);
        await _inbox.ArchiveAsync(item.Id);
        var raised = 0;
        _inbox.Changed += () => raised++;

        Assert.True(await _inbox.MarkReadAsync(item.Id));
        Assert.True(await _inbox.ArchiveAsync(item.Id));
        Assert.False(await _inbox.ArchiveAsync("nope"));

        Assert.Equal(0, raised);
    }

    /// <summary>A clock the test moves by hand.</summary>
    private sealed class Clock : TimeProvider
    {
        private DateTimeOffset _now;

        public Clock(DateTimeOffset start) => _now = start;

        public void Advance(TimeSpan by) => _now += by;

        public override DateTimeOffset GetUtcNow() => _now;
    }

    [Fact]
    public async Task An_unread_item_of_the_same_kind_and_title_is_kept_as_it_is()
    {
        var draft = new InboxItemDraft("update-ready", "Same", "detail", null, null);

        var first = await _inbox.AddUnlessUnreadAsync(draft);
        var second = await _inbox.AddUnlessUnreadAsync(draft);

        Assert.True(first.Added);
        Assert.False(second.Added);
        Assert.Equal(first.Item.Id, second.Item.Id);
        Assert.Single(await _inbox.ListAsync(InboxView.All));

        await _inbox.MarkReadAsync(first.Item.Id);
        var third = await _inbox.AddUnlessUnreadAsync(draft);

        Assert.True(third.Added);
        Assert.Equal(2, (await _inbox.ListAsync(InboxView.All)).Count);
    }

    [Fact]
    public async Task A_failed_first_purge_does_not_break_later_lists()
    {
        var failing = new FailsOnce(_time);
        var inbox = new InboxService(_store, failing);

        await Assert.ThrowsAsync<InvalidOperationException>(() => inbox.ListAsync(InboxView.All));

        Assert.Empty(await inbox.ListAsync(InboxView.All));
    }

    private sealed class FailsOnce(TimeProvider inner) : TimeProvider
    {
        private bool _failed;

        public override DateTimeOffset GetUtcNow()
        {
            if (_failed)
                return inner.GetUtcNow();
            _failed = true;
            throw new InvalidOperationException("first read of the clock fails");
        }
    }
}
