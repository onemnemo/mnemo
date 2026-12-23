using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Identity;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Host.Databases;
using Mnemo.Host.Trash;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Services.Notes.Trash;
using static Mnemo.Host.Contracts.Input;

namespace Mnemo.Host.Notes;

// Every route is closed until the sid migration completes.
public static class NoteEndpoints
{

    // The commit binds every block as one JSON body, so a long note can pass Kestrel's 30 MB default.
    internal const long MaxContentBytes = 512L * 1024 * 1024;

    public static void MapNotes(this IEndpointRouteBuilder endpoints)
    {
        // Summaries are read because bodies would be parsed and then dropped.
        endpoints.MapGet("/api/notes", async (
            INoteService notes,
            [FromServices] IDatabaseStore? databases,
            [FromServices] ILoggerService? logger,
            CancellationToken cancellationToken) =>
        {
            var all = await notes.GetAllNoteSummariesAsync().ConfigureAwait(false);
            var ids = await NoteDatabaseIds.ReadAsync(databases, logger, cancellationToken).ConfigureAwait(false);
            return all.Select(note => NoteSummaryDto.FromSummary(note) with
            {
                DatabaseId = ids.Rows.GetValueOrDefault(note.NoteId),
                PageDatabaseId = ids.Pages.GetValueOrDefault(note.NoteId),
            }).ToList();
        }).RequireNotesMigrated();

        endpoints.MapGet("/api/notes/{id}", async (
            string id,
            INoteService notes,
            [FromServices] IDatabaseStore? databases,
            [FromServices] ILoggerService? logger,
            CancellationToken cancellationToken) =>
        {
            var note = await notes.GetNoteAsync(id).ConfigureAwait(false);
            if (note is null)
                return Results.NotFound(new ErrorDto("unknown_note", $"No note '{id}'."));

            var (row, page) = await NoteDatabaseIds.ReadOneAsync(databases, logger, id, cancellationToken).ConfigureAwait(false);
            return Results.Ok(NoteDto.FromModel(note) with { DatabaseId = row, PageDatabaseId = page });
        }).RequireNotesMigrated();

        endpoints.MapPost("/api/notes", async (
            CreateNoteDto body,
            INoteService notes,
            INoteFolderService folderService,
            CancellationToken cancellationToken) =>
        {
            var folderId = Blank(body.FolderId);
            var folders = (await folderService.GetAllFoldersAsync().ConfigureAwait(false)).ToList();
            if (folderId is not null && !folders.Any(f => f.FolderId == folderId))
                return Results.BadRequest(new ErrorDto("unknown_folder", $"No note folder '{folderId}'."));

            var parentNoteId = Blank(body.ParentNoteId);
            if (parentNoteId is not null && await notes.GetNoteAsync(parentNoteId).ConfigureAwait(false) is null)
                return Results.BadRequest(new ErrorDto("unknown_note", $"No note '{parentNoteId}'."));

            var note = new Note
            {
                Title = body.Title?.Trim() ?? string.Empty,
                FolderId = folderId,
                ParentNoteId = parentNoteId,
                Order = await notes.GetNextNoteOrderAsync(folderId, cancellationToken).ConfigureAwait(false),
            };

            var saved = await notes.SaveNoteAsync(note).ConfigureAwait(false);
            return saved.IsSuccess
                ? Results.Ok(NoteDto.FromModel(note))
                : Results.StatusCode(StatusCodes.Status500InternalServerError);
        }).RequireNotesMigrated();

        endpoints.MapPost("/api/notes/{id}/duplicate", async (
            string id,
            DuplicateNoteDto body,
            INoteService notes,
            [FromServices] IDatabaseStore databases,
            [FromServices] ISyncEnabled sync,
            [FromServices] ILoggerService? logger,
            CancellationToken cancellationToken) =>
        {
            if (await notes.GetNoteAsync(id).ConfigureAwait(false) is not { } source)
                return Results.NotFound(new ErrorDto("unknown_note", $"No note '{id}'."));
            if (await DatabaseCreationGate.RefuseCopyAsync(sync, databases, id, cancellationToken).ConfigureAwait(false) is { } refusal)
                return refusal;

            var order = await notes.GetNextNoteOrderAsync(source.FolderId, cancellationToken).ConfigureAwait(false);
            var copy = await databases
                .CopyNoteAsync(id, body.Title?.Trim() ?? source.Title, order, cancellationToken)
                .ConfigureAwait(false);
            if (copy is null)
                return Results.NotFound(new ErrorDto("unknown_note", $"No note '{id}'."));

            var (row, page) = await NoteDatabaseIds.ReadOneAsync(databases, logger, copy.NoteId, cancellationToken).ConfigureAwait(false);
            return Results.Ok(NoteDto.FromModel(copy) with { DatabaseId = row, PageDatabaseId = page });
        }).RequireNotesMigrated();

        endpoints.MapPut("/api/notes/{id}/metadata", async (
            string id,
            UpdateNoteMetadataDto body,
            INoteService notes,
            INoteFolderService folderService,
            INoteCommitStore commits) =>
        {
            if (await notes.GetNoteAsync(id).ConfigureAwait(false) is null)
                return Results.NotFound(new ErrorDto("unknown_note", $"No note '{id}'."));

            // An empty title is allowed. The app shows a placeholder name for it.
            if (body.Title is null)
                return Results.BadRequest(new ErrorDto("invalid_name", "A note title is required."));
            var title = body.Title.Trim();

            var folderId = Blank(body.FolderId);
            var folders = (await folderService.GetAllFoldersAsync().ConfigureAwait(false)).ToList();
            if (folderId is not null && !folders.Any(f => f.FolderId == folderId))
                return Results.BadRequest(new ErrorDto("unknown_folder", $"No note folder '{folderId}'."));

            var parentNoteId = Blank(body.ParentNoteId);
            if (parentNoteId is not null)
            {
                if (await notes.GetNoteAsync(parentNoteId).ConfigureAwait(false) is null)
                    return Results.BadRequest(new ErrorDto("unknown_note", $"No note '{parentNoteId}'."));
                if (await WouldCycleAsync(notes, id, parentNoteId).ConfigureAwait(false))
                    return Results.BadRequest(new ErrorDto("invalid_parent", "A note cannot be filed under itself."));
            }

            var metadata = new NoteMetadata(
                title,
                folderId,
                parentNoteId,
                body.Order,
                body.IsFavorite,
                Blank(body.Emoji),
                Blank(body.Cover),
                Blank(body.CoverCrop),
                body.Tags is null
                    ? null
                    : [.. body.Tags.Select(t => t.Trim()).Where(t => t.Length > 0).Distinct()],
                string.Empty);

            var result = await commits.UpdateMetadataAsync(id, metadata).ConfigureAwait(false);
            return result.Outcome switch
            {
                NoteCommitOutcome.Applied => Results.NoContent(),
                NoteCommitOutcome.NotFound => Results.NotFound(new ErrorDto("unknown_note", $"No note '{id}'.")),
                _ => Results.StatusCode(StatusCodes.Status500InternalServerError),
            };
        }).RequireNotesMigrated();

        // Writes the title alone, read fresh inside the transaction, so a row title edit cannot undo a
        // metadata change made from another window. An empty title is allowed here too.
        endpoints.MapPut("/api/notes/{id}/title", async (string id, RenameNoteDto body, INoteCommitStore commits) =>
        {
            if (body.Title is null)
                return Results.BadRequest(new ErrorDto("invalid_name", "A note title is required."));

            var result = await commits.RenameAsync(id, body.Title.Trim()).ConfigureAwait(false);
            return result.Outcome == NoteCommitOutcome.Applied
                ? Results.NoContent()
                : Results.NotFound(new ErrorDto("unknown_note", $"No note '{id}'."));
        }).RequireNotesMigrated();

        // Tags are read fresh inside the transaction so a stale snapshot cannot undo a rename.
        endpoints.MapPost("/api/notes/{id}/tags", async (string id, EditNoteTagsDto body, INoteCommitStore commits) =>
        {
            var result = await commits
                .EditTagsAsync(id, CleanTags(body.Add), CleanTags(body.Remove))
                .ConfigureAwait(false);
            return result.Outcome == NoteCommitOutcome.Applied
                ? Results.NoContent()
                : Results.NotFound(new ErrorDto("unknown_note", $"No note '{id}'."));
        }).RequireNotesMigrated();

        endpoints.MapPost("/api/notes/{id}/tags/rename", async (string id, RenameNoteTagDto body, INoteCommitStore commits) =>
        {
            var from = body.From?.Trim() ?? string.Empty;
            var to = body.To?.Trim() ?? string.Empty;
            if (from.Length == 0 || to.Length == 0)
                return Results.BadRequest(new ErrorDto("invalid_name", "A tag rename needs both names."));

            var result = await commits.RenameTagAsync(id, from, to).ConfigureAwait(false);
            return result.Outcome == NoteCommitOutcome.Applied
                ? Results.NoContent()
                : Results.NotFound(new ErrorDto("unknown_note", $"No note '{id}'."));
        }).RequireNotesMigrated();

        // The tag changes everywhere are one transaction each, so a note that fails cannot leave the rest half done.
        endpoints.MapPost("/api/notes/tags/rename", async (RenameNoteTagDto body, INoteCommitStore commits, CancellationToken cancellationToken) =>
        {
            var from = body.From?.Trim() ?? string.Empty;
            var to = body.To?.Trim() ?? string.Empty;
            if (from.Length == 0 || to.Length == 0)
                return Results.BadRequest(new ErrorDto("invalid_name", "A tag rename needs both names."));

            var ids = await commits.RenameTagEverywhereAsync(from, to, cancellationToken).ConfigureAwait(false);
            return Results.Ok(new NoteIdsDto(ids));
        }).RequireNotesMigrated();

        endpoints.MapPost("/api/notes/tags/remove", async (RemoveTagDto body, INoteCommitStore commits, CancellationToken cancellationToken) =>
        {
            var tag = body.Tag?.Trim() ?? string.Empty;
            if (tag.Length == 0)
                return Results.BadRequest(new ErrorDto("invalid_name", "A tag is required."));

            var places = await commits.RemoveTagEverywhereAsync(tag, cancellationToken).ConfigureAwait(false);
            return Results.Ok(new NoteTagPlacesDto([.. places.Select(p => new NoteTagPlaceDto(p.NoteId, p.Index, p.Tag))]));
        }).RequireNotesMigrated();

        endpoints.MapPost("/api/notes/tags/restore", async (NoteTagPlacesDto body, INoteCommitStore commits, CancellationToken cancellationToken) =>
        {
            var places = (body.Places ?? [])
                .Where(p => p is not null && !string.IsNullOrWhiteSpace(p.NoteId) && !string.IsNullOrWhiteSpace(p.Tag))
                .Select(p => new NoteTagPlace(p.NoteId, Math.Max(0, p.Index), p.Tag.Trim()))
                .ToList();
            var ids = await commits.RestoreTagAsync(places, cancellationToken).ConfigureAwait(false);
            return Results.Ok(new NoteIdsDto(ids));
        }).RequireNotesMigrated();

        // Images keep their reference while the note is in the trash so the sweep leaves them alone.
        endpoints.MapDelete("/api/notes/{id}", async (string id, ITrashService trash, CancellationToken cancellationToken) =>
        {
            var action = await trash
                .DeleteAsync([new TrashDeleteRequest(NoteTrashSource.TrashKind, id)], cancellationToken)
                .ConfigureAwait(false);

            return action.Entries.Count == 0
                ? Results.NotFound(new ErrorDto("unknown_note", $"No note '{id}'."))
                : Results.Ok(TrashActionDto.FromModel(action));
        }).RequireNotesMigrated().RequireTrash();

        // A sub-page went to the trash under the entry of the page above it, so its own id finds nothing in the list.
        endpoints.MapGet("/api/notes/{id}/trash-entry", async (string id, INoteTrashStore store, CancellationToken cancellationToken) =>
            new NoteTrashEntryDto(await store.FindNoteEntryAsync(id, cancellationToken).ConfigureAwait(false)))
            .RequireNotesMigrated().RequireTrash();

        // Metadata is not part of the version so renames do not move it.
        endpoints.MapPut("/api/notes/{id}/content", async (
            string id,
            CommitNoteContentDto body,
            INoteCommitStore commits) =>
        {
            if (string.IsNullOrWhiteSpace(body.RequestId))
                return Results.BadRequest(new ErrorDto("invalid_request", "A commit needs a request id so a retry is not mistaken for a second edit."));

            var blocks = body.Blocks?.ToList() ?? [];
            if (BlockSids.TryPrepareForCommit(blocks, new SidGenerator()) is { } problem)
                return Results.BadRequest(new ErrorDto("invalid_block_sid", problem));

            return CommitAnswer(id, await commits.CommitAsync(id, blocks, body.BaseVer, body.RequestId).ConfigureAwait(false));
        }).RequireNotesMigrated().WithMetadata(new RequestSizeLimitAttribute(MaxContentBytes));

        endpoints.MapPost("/api/notes/{id}/content/changes", async (
            string id,
            CommitNoteChangeDto body,
            INoteCommitStore commits) =>
        {
            if (string.IsNullOrWhiteSpace(body.RequestId))
                return Results.BadRequest(new ErrorDto("invalid_request", "A commit needs a request id so a retry is not mistaken for a second edit."));

            var change = new NoteContentChange(body.From, body.Removed, body.Count, body.SidHash, body.Blocks ?? []);
            return CommitAnswer(id, await commits.CommitChangeAsync(id, change, body.BaseVer, body.RequestId).ConfigureAwait(false));
        }).RequireNotesMigrated().WithMetadata(new RequestSizeLimitAttribute(MaxContentBytes));

        endpoints.MapNoteHeights();
    }

    private static IResult CommitAnswer(string id, NoteCommitResult result)
    {
        var payload = new NoteCommitResultDto(result.Outcome.ToString(), result.Ver);
        return result.Outcome switch
        {
            NoteCommitOutcome.Applied or NoteCommitOutcome.AlreadyApplied => Results.Ok(payload),
            // 409 not 400 since the request was well formed but does not fit the stored note.
            NoteCommitOutcome.Stale or NoteCommitOutcome.Mismatch => Results.Conflict(payload),
            _ => Results.NotFound(new ErrorDto("unknown_note", $"No note '{id}'.")),
        };
    }

    private static async Task<bool> WouldCycleAsync(INoteService notes, string noteId, string parentNoteId)
    {
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var current = parentNoteId;

        while (current is not null && seen.Add(current))
        {
            if (string.Equals(current, noteId, StringComparison.Ordinal))
                return true;

            var parent = await notes.GetNoteAsync(current).ConfigureAwait(false);
            if (parent is null)
                return false;
            current = Blank(parent.ParentNoteId);
        }

        return false;
    }

    private static List<string> CleanTags(IReadOnlyList<string>? tags) =>
        tags is null ? [] : [.. tags.Select(t => t.Trim()).Where(t => t.Length > 0)];

}
