using System;

namespace Mnemo.Core.Models.Inbox;

/// <summary>Which items the inbox lists.</summary>
public enum InboxView
{
    All,

    Unread,

    /// <summary>Kept until they expire.</summary>
    Archived,
}

/// <summary>Kind lets the client word the item in the active language. Title is the English fallback.</summary>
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

/// <summary>The inbox sets the id and the times.</summary>
public sealed record InboxItemDraft(string Kind, string Title, string? Detail = null, string? Action = null, string? ActionArg = null);
