using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Models.Inbox;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;

namespace Mnemo.Host.Inbox;

/// <summary>The things that wait for the user, and the verbs the inbox popover offers on them.</summary>
public static class InboxEndpoints
{
    private const int MaxTitleLength = 120;
    private const int MaxDetailLength = 500;

    private static readonly SemaphoreSlim ReportGate = new(1, 1);

    public static void MapInbox(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/inbox", async (string? view, IInboxService inbox, CancellationToken cancellationToken) =>
        {
            if (!TryParseView(view, out var parsed))
                return Results.BadRequest(new ErrorDto("invalid_view", "The view must be all, unread or archived."));

            var items = await inbox.ListAsync(parsed, cancellationToken).ConfigureAwait(false);
            return Results.Ok(items.Select(InboxItemDto.FromModel).ToList());
        });

        endpoints.MapPost("/api/inbox", async (InboxReportDto? body, IInboxService inbox, CancellationToken cancellationToken) =>
        {
            var title = body?.Title?.Trim();
            if (body is null || !InboxKinds.WebReported.Contains(body.Kind ?? ""))
                return Results.BadRequest(new ErrorDto("invalid_kind", "That kind of inbox item cannot be reported."));
            if (string.IsNullOrEmpty(title) || title.Length > MaxTitleLength)
                return Results.BadRequest(new ErrorDto("invalid_title", $"The title must be 1 to {MaxTitleLength} characters."));

            var detail = string.IsNullOrWhiteSpace(body.Detail) ? null : body.Detail.Trim();
            if (detail is not null && detail.Length > MaxDetailLength)
                return Results.BadRequest(new ErrorDto("invalid_detail", $"The detail must be at most {MaxDetailLength} characters."));

            // One host process writes the inbox, so a gate makes the check and the insert one step.
            await ReportGate.WaitAsync(cancellationToken).ConfigureAwait(false);
            try
            {
                var unread = await inbox.ListAsync(InboxView.Unread, cancellationToken).ConfigureAwait(false);
                var same = unread.FirstOrDefault(item => item.Kind == body.Kind && item.Title == title);
                if (same is not null)
                    return Results.Ok(InboxItemDto.FromModel(same));

                var added = await inbox.AddAsync(new InboxItemDraft(body.Kind!, title, detail), cancellationToken).ConfigureAwait(false);
                return Results.Created($"/api/inbox/{added.Id}", InboxItemDto.FromModel(added));
            }
            finally
            {
                ReportGate.Release();
            }
        });

        endpoints.MapPut("/api/inbox/{id}/read", async (string id, IInboxService inbox, CancellationToken cancellationToken) =>
            await inbox.MarkReadAsync(id, cancellationToken).ConfigureAwait(false)
                ? Results.NoContent()
                : Results.NotFound(new ErrorDto("unknown_item", $"No inbox item '{id}'.")));

        endpoints.MapPut("/api/inbox/{id}/archive", async (string id, IInboxService inbox, CancellationToken cancellationToken) =>
            await inbox.ArchiveAsync(id, cancellationToken).ConfigureAwait(false)
                ? Results.NoContent()
                : Results.NotFound(new ErrorDto("unknown_item", $"No inbox item '{id}'.")));

        endpoints.MapPost("/api/inbox/read-all", async (IInboxService inbox, CancellationToken cancellationToken) =>
        {
            await inbox.MarkAllReadAsync(cancellationToken).ConfigureAwait(false);
            return Results.NoContent();
        });

        endpoints.MapPost("/api/inbox/archive-read", async (IInboxService inbox, CancellationToken cancellationToken) =>
        {
            await inbox.ArchiveReadAsync(cancellationToken).ConfigureAwait(false);
            return Results.NoContent();
        });
    }

    private static bool TryParseView(string? text, out InboxView view)
    {
        view = InboxView.All;
        if (string.IsNullOrWhiteSpace(text))
            return true;

        return Enum.TryParse(text, ignoreCase: true, out view) && Enum.IsDefined(view);
    }
}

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
