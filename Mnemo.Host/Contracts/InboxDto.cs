using Mnemo.Core.Models.Inbox;

namespace Mnemo.Host.Contracts;

/// <summary>What the web reports into the inbox. An identical unread row is kept as it is.</summary>
public sealed record InboxReportDto(string? Kind, string? Title, string? Detail);

/// <summary>One inbox row. The times are UTC.</summary>
public sealed record InboxItemDto(
    string Id,
    string Kind,
    string Title,
    string? Detail,
    string? Action,
    string? ActionArg,
    DateTimeOffset CreatedAt,
    DateTimeOffset? ReadAt,
    DateTimeOffset? ArchivedAt)
{
    public static InboxItemDto FromModel(InboxItem item) => new(
        item.Id, item.Kind, item.Title, item.Detail, item.Action, item.ActionArg, item.CreatedAt, item.ReadAt, item.ArchivedAt);
}
