using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Inbox;

namespace Mnemo.Core.Services;

/// <summary>Items outlive the toast that announced them.</summary>
public interface IInboxService
{
    event Action? Changed;

    /// <summary>Archived items older than the retention period are purged during the call.</summary>
    Task<IReadOnlyList<InboxItem>> ListAsync(InboxView view, CancellationToken cancellationToken = default);

    Task<InboxItem> AddAsync(InboxItemDraft draft, CancellationToken cancellationToken = default);

    Task<(InboxItem Item, bool Added)> AddUnlessUnreadAsync(InboxItemDraft draft, CancellationToken cancellationToken = default);

    Task<bool> MarkReadAsync(string id, CancellationToken cancellationToken = default);

    /// <summary>An archived item counts as read.</summary>
    Task<bool> ArchiveAsync(string id, CancellationToken cancellationToken = default);

    Task<int> MarkAllReadAsync(CancellationToken cancellationToken = default);

    Task<int> ArchiveReadAsync(CancellationToken cancellationToken = default);

    Task<int> ResolveKindAsync(string kind, CancellationToken cancellationToken = default);
}
