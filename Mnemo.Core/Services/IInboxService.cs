using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Inbox;

namespace Mnemo.Core.Services;

/// <summary>
/// The things that wait for the user: an update to install, a backup or an import that failed. They
/// outlive the toast that announced them, so dismissing a toast never loses the item.
/// </summary>
public interface IInboxService
{
    /// <summary>Raised after any write, so a client can refetch.</summary>
    event Action? Changed;

    /// <summary>Newest first. Archived items older than the retention period are purged on the way.</summary>
    Task<IReadOnlyList<InboxItem>> ListAsync(InboxView view, CancellationToken cancellationToken = default);

    Task<InboxItem> AddAsync(InboxItemDraft draft, CancellationToken cancellationToken = default);

    /// <summary>
    /// Adds the draft unless an unread item of the same kind and title is already there. Returns the
    /// item that is now in the inbox and whether this call added it.
    /// </summary>
    Task<(InboxItem Item, bool Added)> AddUnlessUnreadAsync(InboxItemDraft draft, CancellationToken cancellationToken = default);

    Task<bool> MarkReadAsync(string id, CancellationToken cancellationToken = default);

    /// <summary>Archives the item. An archived item counts as read.</summary>
    Task<bool> ArchiveAsync(string id, CancellationToken cancellationToken = default);

    Task<int> MarkAllReadAsync(CancellationToken cancellationToken = default);

    Task<int> ArchiveReadAsync(CancellationToken cancellationToken = default);

    /// <summary>Archives every live item of a kind, for a source whose condition no longer holds.</summary>
    Task<int> ResolveKindAsync(string kind, CancellationToken cancellationToken = default);
}
