using Mnemo.Core.Enums;
using Mnemo.Core.Models.Inbox;
using Mnemo.Core.Services;
using Mnemo.Host.Inbox;

namespace Mnemo.Host.Tests.Inbox;

/// <summary>What a source puts in a row and what it keeps for the log.</summary>
public sealed class InboxSourcesTests
{
    [Fact]
    public async Task A_failed_backup_row_carries_no_raw_message_and_the_log_keeps_it()
    {
        var inbox = new Capture();
        var logger = new Recorder();

        await InboxSources.BackupFailedAsync(inbox, logger, @"Could not write C:\Users\ada\Backups\mnemo.zip");

        var draft = Assert.Single(inbox.Drafts);
        Assert.Equal(InboxKinds.BackupFailed, draft.Kind);
        Assert.Null(draft.Detail);
        Assert.Contains(logger.Messages, message => message.Contains(@"C:\Users\ada\Backups\mnemo.zip"));
    }

    [Fact]
    public async Task A_failed_import_row_carries_only_the_count_and_the_log_keeps_each_error()
    {
        var inbox = new Capture();
        var logger = new Recorder();

        await InboxSources.ImportFailedAsync(inbox, logger, [@"""C:\notes\a.md"": bad", @"""C:\notes\b.md"": bad"]);

        var draft = Assert.Single(inbox.Drafts);
        Assert.Equal(InboxKinds.ImportFailed, draft.Kind);
        Assert.Equal("2", draft.Detail);
        Assert.Equal(2, logger.Messages.Count(message => message.Contains(@"C:\notes\")));
    }

    private sealed class Recorder : ILoggerService
    {
        public List<string> Messages { get; } = [];

        public void Log(LogLevel level, string category, string message, Exception? exception = null) => Messages.Add(message);
    }

    private sealed class Capture : IInboxService
    {
        public List<InboxItemDraft> Drafts { get; } = [];

        public event Action? Changed
        {
            add { }
            remove { }
        }

        public Task<InboxItem> AddAsync(InboxItemDraft draft, CancellationToken cancellationToken = default)
        {
            Drafts.Add(draft);
            return Task.FromResult(new InboxItem("1", draft.Kind, draft.Title, draft.Detail, draft.Action, draft.ActionArg, DateTimeOffset.UtcNow, null, null));
        }

        public async Task<(InboxItem Item, bool Added)> AddUnlessUnreadAsync(InboxItemDraft draft, CancellationToken cancellationToken = default) =>
            (await AddAsync(draft, cancellationToken), true);

        public Task<IReadOnlyList<InboxItem>> ListAsync(InboxView view, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<InboxItem>>([]);

        public Task<bool> MarkReadAsync(string id, CancellationToken cancellationToken = default) => Task.FromResult(true);

        public Task<bool> ArchiveAsync(string id, CancellationToken cancellationToken = default) => Task.FromResult(true);

        public Task<int> MarkAllReadAsync(CancellationToken cancellationToken = default) => Task.FromResult(0);

        public Task<int> ArchiveReadAsync(CancellationToken cancellationToken = default) => Task.FromResult(0);

        public Task<int> ResolveKindAsync(string kind, CancellationToken cancellationToken = default) => Task.FromResult(0);
    }
}
