using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Models.Library;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Host.Databases;
using Mnemo.Host.Notes;
using Mnemo.Host.Trash;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Library;
using static Mnemo.Host.Contracts.Input;

namespace Mnemo.Host.Library;

public static class LibraryTreeEndpoints
{
    private const string DefaultName = "New folder";

    public static void MapLibraryTree(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/library/folders", async (ILibraryFolderService folders, CancellationToken cancellationToken) =>
        {
            var all = await folders.ListAsync(cancellationToken).ConfigureAwait(false);
            return all.Select(LibraryFolderDto.FromModel).ToList();
        }).RequireLibraryReady();

        endpoints.MapPost("/api/library/folders", async (
            SaveLibraryFolderDto body,
            ILibraryFolderService folders,
            CancellationToken cancellationToken) =>
        {
            var parentId = Blank(body.ParentId);
            if (parentId is not null && await folders.GetAsync(parentId, cancellationToken).ConfigureAwait(false) is null)
                return Results.BadRequest(new ErrorDto("unknown_folder", $"No folder '{parentId}'."));

            var created = await folders
                .CreateAsync(Blank(body.Name) ?? DefaultName, parentId, cancellationToken)
                .ConfigureAwait(false);
            if (!created.IsSuccess || created.Value is null)
                return Results.StatusCode(StatusCodes.Status500InternalServerError);

            var folder = created.Value;
            if (body.Order is { } order)
                await folders.UpdateAsync(folder.Id, new LibraryFolderUpdate(null, parentId, order), cancellationToken).ConfigureAwait(false);

            var saved = await folders.GetAsync(folder.Id, cancellationToken).ConfigureAwait(false) ?? folder;
            return Results.Ok(LibraryFolderDto.FromModel(saved));
        }).RequireLibraryReady();

        endpoints.MapPut("/api/library/folders/{id}", async (
            string id,
            SaveLibraryFolderDto body,
            ILibraryFolderService folders,
            CancellationToken cancellationToken) =>
        {
            var name = body.Name?.Trim();
            var updated = await folders
                .UpdateAsync(id, new LibraryFolderUpdate(name, body.ParentId, body.Order), cancellationToken)
                .ConfigureAwait(false);

            return updated switch
            {
                LibraryFolderUpdateResult.Updated => Results.NoContent(),
                LibraryFolderUpdateResult.NotFound => Results.NotFound(new ErrorDto("unknown_folder", $"No folder '{id}'.")),
                LibraryFolderUpdateResult.InvalidName => Results.BadRequest(new ErrorDto("invalid_name", "A folder name is required.")),
                LibraryFolderUpdateResult.UnknownParent => Results.BadRequest(new ErrorDto("unknown_folder", $"No folder '{Blank(body.ParentId)}'.")),
                _ => Results.BadRequest(new ErrorDto("invalid_parent", "A folder cannot be moved inside itself.")),
            };
        }).RequireLibraryReady();

        endpoints.MapDelete("/api/library/folders/{id}", async (
            string id,
            ITrashService trash,
            CancellationToken cancellationToken) =>
        {
            var action = await trash
                .DeleteAsync([new TrashDeleteRequest(LibraryFolderTrashSource.TrashKind, id)], cancellationToken)
                .ConfigureAwait(false);

            return action.Entries.Count == 0
                ? Results.NotFound(new ErrorDto("unknown_folder", $"No folder '{id}'."))
                : Results.Ok(TrashActionDto.FromModel(action));
        }).RequireLibraryReady().RequireTrash();

        endpoints.MapGet("/api/library/items", async (
            INoteService notes,
            IFlashcardLibraryService decks,
            IMindmapService maps,
            [FromServices] IDatabaseStore? databases,
            [FromServices] ILoggerService? logger,
            CancellationToken cancellationToken) =>
        {
            var items = new List<LibraryItemDto>();
            var ids = await NoteDatabaseIds.ReadAsync(databases, logger, cancellationToken).ConfigureAwait(false);

            foreach (var note in await notes.GetAllNoteSummariesAsync().ConfigureAwait(false))
                items.Add(new LibraryItemDto(note.NoteId, "note", note.Title, note.FolderId, note.Order, note.ParentNoteId, note.Emoji, note.IsEmpty, ids.Rows.GetValueOrDefault(note.NoteId), ids.Pages.GetValueOrDefault(note.NoteId)));

            foreach (var deck in await decks.ListDeckHeadersAsync(cancellationToken).ConfigureAwait(false))
                items.Add(new LibraryItemDto(deck.Id, "deck", deck.Name, deck.FolderId, deck.SortOrder, null, null));

            var listed = await maps.ListAsync(cancellationToken).ConfigureAwait(false);
            if (!listed.IsSuccess || listed.Value is null)
                return Results.StatusCode(StatusCodes.Status500InternalServerError);

            // Maps have no stored position. The store lists them newest first.
            var position = 0;
            foreach (var map in listed.Value)
                items.Add(new LibraryItemDto(map.Id, "map", map.Title, map.FolderId, position++, null, null));

            return Results.Ok(items);
        }).RequireNotesMigrated().RequireLibraryReady();
    }
}
