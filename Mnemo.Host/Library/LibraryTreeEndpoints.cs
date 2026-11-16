using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Models.Library;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Host.Notes;
using Mnemo.Host.Trash;
using Mnemo.Infrastructure.Services.Library;

namespace Mnemo.Host.Library;

/// <summary>The one folder tree notes, decks and mind maps share, and a light list of what sits in it.</summary>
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
                .CreateAsync(Blank(body.Name) ?? DefaultName, parentId, null, cancellationToken)
                .ConfigureAwait(false);
            if (!created.IsSuccess || created.Value is null)
                return Results.StatusCode(StatusCodes.Status500InternalServerError);

            var folder = created.Value;
            if (body.Order is { } order)
                await PlaceAsync(folders, folder.Id, parentId, order, cancellationToken).ConfigureAwait(false);

            var saved = await folders.GetAsync(folder.Id, cancellationToken).ConfigureAwait(false) ?? folder;
            return Results.Ok(LibraryFolderDto.FromModel(saved));
        }).RequireLibraryReady();

        endpoints.MapPut("/api/library/folders/{id}", async (
            string id,
            SaveLibraryFolderDto body,
            ILibraryFolderService folders,
            CancellationToken cancellationToken) =>
        {
            var all = await folders.ListAsync(cancellationToken).ConfigureAwait(false);
            if (all.All(f => f.Id != id))
                return Results.NotFound(new ErrorDto("unknown_folder", $"No folder '{id}'."));

            var name = body.Name?.Trim();
            if (body.Name is not null && string.IsNullOrEmpty(name))
                return Results.BadRequest(new ErrorDto("invalid_name", "A folder name is required."));

            var parentId = Blank(body.ParentId);
            if (parentId is not null && all.All(f => f.Id != parentId))
                return Results.BadRequest(new ErrorDto("unknown_folder", $"No folder '{parentId}'."));

            var parentById = all.ToDictionary(f => f.Id, f => f.ParentId, StringComparer.Ordinal);
            if (LibraryTree.IsSelfOrDescendant(parentById, id, parentId))
                return Results.BadRequest(new ErrorDto("invalid_parent", "A folder cannot be moved inside itself."));

            var updated = await folders
                .UpdateAsync(id, new LibraryFolderUpdate(name, parentId, body.Order), cancellationToken)
                .ConfigureAwait(false);
            if (updated.IsSuccess)
                return Results.NoContent();

            return await folders.GetAsync(id, cancellationToken).ConfigureAwait(false) is null
                ? Results.NotFound(new ErrorDto("unknown_folder", $"No folder '{id}'."))
                : Results.BadRequest(new ErrorDto("invalid_parent", "The folder could not be moved there."));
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
            CancellationToken cancellationToken) =>
        {
            var items = new List<LibraryItemDto>();

            foreach (var note in await notes.GetAllNoteSummariesAsync().ConfigureAwait(false))
                items.Add(new LibraryItemDto(note.NoteId, "note", note.Title, note.FolderId, note.Order, note.ParentNoteId, note.Emoji));

            foreach (var deck in await decks.ListDeckHeadersAsync(cancellationToken).ConfigureAwait(false))
                items.Add(new LibraryItemDto(deck.Id, "deck", deck.Name, deck.FolderId, deck.SortOrder, null, null));

            var listed = await maps.ListAsync(cancellationToken).ConfigureAwait(false);
            if (!listed.IsSuccess || listed.Value is null)
                return Results.StatusCode(StatusCodes.Status500InternalServerError);

            // Maps have no stored position, so they keep the order the store lists them in, newest first.
            var position = 0;
            foreach (var map in listed.Value)
                items.Add(new LibraryItemDto(map.Id, "map", map.Title, map.FolderId, position++, null, null));

            return Results.Ok(items);
        }).RequireNotesMigrated().RequireLibraryReady();
    }

    /// <summary>Puts the folder at <paramref name="order"/> among its siblings, counted without itself.</summary>
    private static async Task PlaceAsync(
        ILibraryFolderService folders,
        string id,
        string? parentId,
        int order,
        CancellationToken cancellationToken)
    {
        var siblings = (await folders.ListAsync(cancellationToken).ConfigureAwait(false))
            .Where(f => string.Equals(f.ParentId, parentId, StringComparison.Ordinal) && f.Id != id)
            .Select(f => f.Id)
            .ToList();
        siblings.Insert(Math.Clamp(order, 0, siblings.Count), id);
        await folders.ReorderAsync(parentId, siblings, cancellationToken).ConfigureAwait(false);
    }

    private static string? Blank(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}

/// <summary>A folder in the shared tree.</summary>
public sealed record LibraryFolderDto(string Id, string Name, string? ParentId, int Order)
{
    public static LibraryFolderDto FromModel(LibraryFolder model) => new(model.Id, model.Name, model.ParentId, model.SortOrder);
}

/// <summary>Create and update body. The id comes from the route on update. A missing name keeps the name and a missing order keeps the place or goes last under a new parent.</summary>
public sealed record SaveLibraryFolderDto(string? Name, string? ParentId, int? Order);

/// <summary>One note, deck or map. Only pages carry a parent page and an icon.</summary>
public sealed record LibraryItemDto(string Id, string Kind, string Title, string? FolderId, int Order, string? ParentNoteId, string? Icon = null);
