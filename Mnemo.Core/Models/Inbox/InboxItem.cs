using System;

namespace Mnemo.Core.Models.Inbox;

/// <summary>Which items the inbox lists.</summary>
public enum InboxView
{
    /// <summary>Everything that is not archived.</summary>
    All,

    /// <summary>Not archived and not yet read.</summary>
    Unread,

    /// <summary>Archived items, kept until they expire.</summary>
    Archived,
}

/// <summary>
/// One thing that waits for the user. <see cref="Kind"/> says what it is so the client can word it
/// in the active language. <see cref="Title"/> is the English fallback and <see cref="Detail"/> is
/// the data the wording needs, such as a version or an error message.
/// </summary>
public sealed record InboxItem(
    string Id,
    string Kind,
    string Title,
    string? Detail,
    string? Action,
    string? ActionArg,
    DateTimeOffset CreatedAt,
    DateTimeOffset? ReadAt,
    DateTimeOffset? ArchivedAt);

/// <summary>What a source hands the inbox. The id and the times are the inbox's own.</summary>
public sealed record InboxItemDraft(string Kind, string Title, string? Detail = null, string? Action = null, string? ActionArg = null);
