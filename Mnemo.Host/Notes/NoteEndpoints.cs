using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Identity;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Host.Trash;
using Mnemo.Infrastructure.Services.Notes.Trash;

namespace Mnemo.Host.Notes;

/// <summary>
/// Reading, creating, retitling, filing and deleting notes, and the one endpoint that
/// writes a note's body.
/// <para>
/// That last one is <c>PUT /api/notes/{id}/content</c>, and it is deliberately the only
/// one: it takes the version the client edited and applies the write only if the note is
/// still on it. A plain content <c>PUT</c> alongside it would be a second way to write the
/// same bytes with none of those checks, and the two would drift the first time the commit
/// path learned something the plain one did not.
/// </para>
/// <para>
/// The two write endpoints own disjoint halves of a note and neither reads the other's half
/// across a request boundary, so a rename and a keystroke land in either order without one
/// undoing the other. That is also why renaming an open note does not move its version: the
/// editor's version is its edit token, and metadata is not part of what it edits.
/// </para>
/// <para>
/// Every route here is closed until the sid migration completes; see <see cref="NotesReady"/>.
/// </para>
/// </summary>
public static class NoteEndpoints
{
    private const string DefaultTitle = "Untitled";

    public static void MapNotes(this IEndpointRouteBuilder endpoints)
    {
        // Ordered newest-first by the service. The sidebar re-sorts into tree order
        // itself, and reads the body of nothing it lists, which is why this asks for
        // summaries: the bodies would be parsed out of storage and then dropped.
        endpoints.MapGet("/api/notes", async (INoteService notes) =>
        {
            var all = await notes.GetAllNoteSummariesAsync().ConfigureAwait(false);
            return all.Select(NoteSummaryDto.FromSummary).ToList();
        }).RequireNotesMigrated();

        endpoints.MapGet("/api/notes/{id}", async (string id, INoteService notes) =>
        {
            var note = await notes.GetNoteAsync(id).ConfigureAwait(false);
            return note is null
                ? Results.NotFound(new ErrorDto("unknown_note", $"No note '{id}'."))
                : Results.Ok(NoteDto.FromModel(note));
        }).RequireNotesMigrated();

        endpoints.MapPost("/api/notes", async (
            CreateNoteDto body,
            INoteService notes,
            INoteFolderService folderService) =>
        {
            var folderId = Blank(body.FolderId);
            var folders = (await folderService.GetAllFoldersAsync().ConfigureAwait(false)).ToList();
            if (folderId is not null && !folders.Any(f => f.FolderId == folderId))
                return Results.BadRequest(new ErrorDto("unknown_folder", $"No note folder '{folderId}'."));

            var parentNoteId = Blank(body.ParentNoteId);
            if (parentNoteId is not null && await notes.GetNoteAsync(parentNoteId).ConfigureAwait(false) is null)
                return Results.BadRequest(new ErrorDto("unknown_note", $"No note '{parentNoteId}'."));

            // Placement needs the folder each note is filed in and the position it holds there,
            // and nothing else, so this reads summaries rather than the whole library.
            var existing = await notes.GetAllNoteSummariesAsync().ConfigureAwait(false);
            var note = new Note
            {
                Title = Blank(body.Title) ?? DefaultTitle,
                FolderId = folderId,
                ParentNoteId = parentNoteId,
                Order = NoteTree.NextNoteOrder(existing, folderId),
            };

            var saved = await notes.SaveNoteAsync(note).ConfigureAwait(false);
            return saved.IsSuccess
                ? Results.Ok(NoteDto.FromModel(note))
                : Results.StatusCode(StatusCodes.Status500InternalServerError);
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

            var title = body.Title?.Trim();
            if (string.IsNullOrEmpty(title))
                return Results.BadRequest(new ErrorDto("invalid_name", "A note title is required."));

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

        // Touches only the tags, read fresh inside the transaction, so a tag edit made from a stale
        // snapshot cannot undo a rename or any other metadata change.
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

        // This note only. Child pages and page blocks pointing here are left alone and render as a
        // missing note, rather than a delete of one note quietly taking a subtree with it.
        //
        // The note is not destroyed: it moves to the trash and stays recoverable for thirty days, so
        // its images keep their last reference and the sweep leaves them alone until it is purged.
        endpoints.MapDelete("/api/notes/{id}", async (string id, ITrashService trash, CancellationToken cancellationToken) =>
        {
            var action = await trash
                .DeleteAsync([new TrashDeleteRequest(NoteTrashSource.TrashKind, id)], cancellationToken)
                .ConfigureAwait(false);

            return action.Entries.Count == 0
                ? Results.NotFound(new ErrorDto("unknown_note", $"No note '{id}'."))
                : Results.Ok(TrashActionDto.FromModel(action));
        }).RequireNotesMigrated().RequireTrash();

        // The only way a note's body is ever written.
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

            var result = await commits.CommitAsync(id, blocks, body.BaseVer, body.RequestId).ConfigureAwait(false);
            var payload = new NoteCommitResultDto(result.Outcome.ToString(), result.Ver);

            return result.Outcome switch
            {
                NoteCommitOutcome.Applied or NoteCommitOutcome.AlreadyApplied => Results.Ok(payload),
                // 409 rather than 400: the request was well formed, the note simply moved on. The
                // client rebases on the returned version instead of correcting anything.
                NoteCommitOutcome.Stale => Results.Conflict(payload),
                _ => Results.NotFound(new ErrorDto("unknown_note", $"No note '{id}'.")),
            };
        }).RequireNotesMigrated();
    }

    /// <summary>
    /// Walks up the page-parent chain from the proposed parent. Reaching the note being
    /// edited means the move would detach it and its descendants from the tree into a
    /// ring that no root walk could ever reach.
    /// </summary>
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

    /// <summary>Null and empty both mean "unset", and a client may send either.</summary>
    private static string? Blank(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
