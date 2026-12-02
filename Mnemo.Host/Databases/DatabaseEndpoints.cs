using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Host.Contracts.Databases;
using Mnemo.Host.Library;
using Mnemo.Host.Notes;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using static Mnemo.Host.Contracts.Input;
using static Mnemo.Infrastructure.Services.Databases.Model.DatabaseNames;

namespace Mnemo.Host.Databases;

/// <summary>
/// Reading a database and its rows, adding a row, setting its cells, moving it and renaming the
/// database. A row is a note, so its content, favourite flag, emoji and deletion go through the note
/// routes; these routes own what the database adds: the cells and the place.
/// <para>
/// A cell write names the cells it changes and nothing else, so a cell or a property this build cannot
/// read is never carried through a client and written back. This build never writes a <c>ref</c> or raw
/// cell and refuses a write that would.
/// </para>
/// </summary>
public static class DatabaseEndpoints
{
    public static void MapDatabases(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/databases/{id}", async (
            string id,
            IDatabaseStore databases,
            INoteService notes,
            CancellationToken cancellationToken) =>
        {
            var record = await databases.GetAsync(id, cancellationToken).ConfigureAwait(false);
            if (record is null)
                return UnknownDatabase(id);

            return Results.Ok(await ToDtoAsync(record, databases, notes, cancellationToken).ConfigureAwait(false));
        }).RequireNotesMigrated().RequireLibraryReady();

        endpoints.MapPut("/api/databases/{id}/title", async (
            string id,
            RenameDatabaseDto body,
            IDatabaseStore databases,
            INoteService notes,
            CancellationToken cancellationToken) =>
        {
            var record = await databases.GetAsync(id, cancellationToken).ConfigureAwait(false);
            if (record is null)
                return UnknownDatabase(id);

            if (record.Placement == PlacementPage)
                return Results.BadRequest(new ErrorDto("database_title_page", "A page database is named by its note. Rename the note instead."));

            var title = Blank(body.Title);
            if (title is null)
                return Results.BadRequest(new ErrorDto("invalid_name", "A database title is required."));

            var updated = await databases.UpdateAsync(id, current => current with { Title = title }, cancellationToken).ConfigureAwait(false);
            return updated is null
                ? UnknownDatabase(id)
                : Results.Ok(await ToDtoAsync(updated, databases, notes, cancellationToken).ConfigureAwait(false));
        }).RequireNotesMigrated().RequireLibraryReady();

        endpoints.MapGet("/api/databases/{id}/rows", async (
            string id,
            IDatabaseStore databases,
            CancellationToken cancellationToken) =>
        {
            if (await databases.GetAsync(id, cancellationToken).ConfigureAwait(false) is null)
                return UnknownDatabase(id);

            var rows = await databases.ListRowsAsync(id, cancellationToken).ConfigureAwait(false);
            return Results.Ok(rows.Select(row => DatabaseRowDto.FromModel(row, held: false)).ToList());
        }).RequireNotesMigrated().RequireLibraryReady();

        endpoints.MapGet("/api/databases/{id}/rows/{noteId}", async (
            string id,
            string noteId,
            IDatabaseStore databases,
            INoteTrashStore trash,
            CancellationToken cancellationToken) =>
        {
            if (await databases.GetAsync(id, cancellationToken).ConfigureAwait(false) is null)
                return UnknownDatabase(id);

            var row = await databases.GetRowAsync(noteId, cancellationToken).ConfigureAwait(false);
            return row is null || row.DatabaseId != id
                ? UnknownRow(noteId)
                : Results.Ok(await ToDtoAsync(row, trash, cancellationToken).ConfigureAwait(false));
        }).RequireNotesMigrated().RequireLibraryReady();

        endpoints.MapPost("/api/databases/{id}/rows", async (
            string id,
            CreateDatabaseRowDto body,
            IDatabaseStore databases,
            CancellationToken cancellationToken) =>
        {
            var record = await databases.GetAsync(id, cancellationToken).ConfigureAwait(false);
            if (record is null)
                return UnknownDatabase(id);

            var cells = ReadCells(record, body.Cells, out var refusal);
            if (refusal is not null)
                return refusal;

            // Row notes carry no title of their own; screens show their placeholder.
            var note = new Note { Title = string.Empty };
            var result = await databases
                .CreateRowsAsync(id, [new NewRow(note, cells)], Blank(body.AfterRowId), Blank(body.BeforeRowId), cancellationToken: cancellationToken)
                .ConfigureAwait(false);
            return result.IsSuccess
                ? Results.Ok(DatabaseRowDto.FromModel(result.Value![0], held: false))
                : Refuse(result.Failure!, id);
        }).RequireNotesMigrated().RequireLibraryReady();

        endpoints.MapPut("/api/databases/{id}/rows/{noteId}/cells", async (
            string id,
            string noteId,
            SetDatabaseCellsDto body,
            IDatabaseStore databases,
            INoteTrashStore trash,
            CancellationToken cancellationToken) =>
        {
            var record = await databases.GetAsync(id, cancellationToken).ConfigureAwait(false);
            if (record is null)
                return UnknownDatabase(id);

            var stored = await databases.GetRowAsync(noteId, cancellationToken).ConfigureAwait(false);
            if (stored is null || stored.DatabaseId != id)
                return UnknownRow(noteId);

            var set = ReadCells(record, body.Set, out var refusal);
            if (refusal is not null)
                return refusal;

            var clear = new List<string>(body.Clear?.Count ?? 0);
            foreach (var propertyId in body.Clear ?? [])
            {
                if (CheckProperty(record, propertyId, out _) is { } clearRefusal)
                    return clearRefusal;
                clear.Add(propertyId);
            }

            // A cell this build cannot write stays as stored, so a write aimed at it is refused here
            // rather than failing inside the store.
            foreach (var propertyId in set is null ? clear : clear.Concat(set.Keys))
            {
                if (stored.Values.TryGetValue(propertyId, out var current) && current is RefCell or RawCell)
                    return ReadOnlyCell(propertyId);
            }

            DatabaseRow? updated;
            try
            {
                updated = await databases.UpdateRowAsync(noteId, row =>
                {
                    var values = new Dictionary<string, CellValue>(row.Values, StringComparer.Ordinal);
                    foreach (var propertyId in clear)
                        values.Remove(propertyId);
                    foreach (var (propertyId, cell) in set ?? new Dictionary<string, CellValue>())
                        values[propertyId] = cell;
                    return row with { Values = values };
                }, cancellationToken).ConfigureAwait(false);
            }
            catch (ArgumentException)
            {
                return Results.BadRequest(new ErrorDto("database_cell_readonly", "A cell of that kind cannot be written."));
            }

            return updated is null
                ? UnknownRow(noteId)
                : Results.Ok(await ToDtoAsync(updated, trash, cancellationToken).ConfigureAwait(false));
        }).RequireNotesMigrated().RequireLibraryReady();

        endpoints.MapPut("/api/databases/{id}/rows/{noteId}/position", async (
            string id,
            string noteId,
            MoveDatabaseRowDto body,
            IDatabaseStore databases,
            INoteTrashStore trash,
            CancellationToken cancellationToken) =>
        {
            if (await databases.GetAsync(id, cancellationToken).ConfigureAwait(false) is null)
                return UnknownDatabase(id);

            var stored = await databases.GetRowAsync(noteId, cancellationToken).ConfigureAwait(false);
            if (stored is null || stored.DatabaseId != id)
                return UnknownRow(noteId);

            var result = await databases
                .MoveRowAsync(noteId, Blank(body.AfterRowId), Blank(body.BeforeRowId), cancellationToken)
                .ConfigureAwait(false);
            return result.IsSuccess
                ? Results.Ok(await ToDtoAsync(result.Value!, trash, cancellationToken).ConfigureAwait(false))
                : Refuse(result.Failure!, id);
        }).RequireNotesMigrated().RequireLibraryReady();
    }

    private static IResult UnknownDatabase(string id) =>
        Results.NotFound(new ErrorDto("unknown_database", $"No database '{id}'."));

    private static IResult UnknownRow(string noteId) =>
        Results.NotFound(new ErrorDto("unknown_row", $"No row '{noteId}' in that database."));

    private static IResult ReadOnlyCell(string propertyId) =>
        Results.BadRequest(new ErrorDto("database_cell_readonly", $"The cell for property '{propertyId}' cannot be written."));

    /// <summary>Maps a store refusal to the response a client reads by its code.</summary>
    private static IResult Refuse(DatabaseFailure failure, string databaseId) => failure.Kind switch
    {
        DatabaseFailureKind.DatabaseMissing => UnknownDatabase(databaseId),
        DatabaseFailureKind.RowMissing => Results.NotFound(new ErrorDto("unknown_row", failure.Message)),
        DatabaseFailureKind.HostUnavailable => Results.Conflict(new ErrorDto("database_host_unavailable", "The page that holds this database is missing or in the trash.")),
        DatabaseFailureKind.NeighbourNotInDatabase => Results.BadRequest(new ErrorDto("database_neighbour_missing", failure.Message)),
        DatabaseFailureKind.NeighboursOutOfOrder => Results.BadRequest(new ErrorDto("database_position_invalid", failure.Message)),
        _ => Results.Json(new ErrorDto("database_failed", "The database could not be changed."), statusCode: StatusCodes.Status500InternalServerError),
    };

    private static async Task<DatabaseDto> ToDtoAsync(
        DatabaseRecord record,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken)
    {
        var title = record.Title;
        if (record.Placement == PlacementPage && await notes.GetNoteAsync(record.HostNoteId).ConfigureAwait(false) is { } host)
            title = host.Title;

        var isLive = await databases.IsLiveAsync(record.Id, cancellationToken).ConfigureAwait(false);
        return DatabaseDto.FromModel(record, title, isLive);
    }

    private static async Task<DatabaseRowDto> ToDtoAsync(DatabaseRow row, INoteTrashStore trash, CancellationToken cancellationToken)
    {
        var held = await trash.HeldNoteIdsAsync(cancellationToken).ConfigureAwait(false);
        return DatabaseRowDto.FromModel(row, held.ContainsKey(row.NoteId));
    }

    /// <summary>
    /// The cells a request names, decoded and checked against the database's properties. Null with a
    /// refusal when any cell is not allowed, and null without one when the request names none.
    /// </summary>
    private static Dictionary<string, CellValue>? ReadCells(
        DatabaseRecord record,
        Dictionary<string, JsonElement>? requested,
        out IResult? refusal)
    {
        refusal = null;
        if (requested is null or { Count: 0 })
            return null;

        var cells = new Dictionary<string, CellValue>(requested.Count, StringComparer.Ordinal);
        foreach (var (propertyId, element) in requested)
        {
            if (CheckProperty(record, propertyId, out var tag) is { } propertyRefusal)
            {
                refusal = propertyRefusal;
                return null;
            }

            var cell = CellValueCodec.Decode(element);
            if (cell is RefCell or RawCell)
            {
                refusal = ReadOnlyCell(propertyId);
                return null;
            }

            if (TagOf(cell) != tag)
            {
                refusal = Results.BadRequest(new ErrorDto("database_cell_type", $"The cell for property '{propertyId}' must be a '{tag}' cell."));
                return null;
            }

            // The cell replaces the stored one, so nothing a newer build kept beside t and v comes along.
            cells[propertyId] = cell with { Extra = null };
        }

        return cells;
    }

    /// <summary>
    /// Null when the property can hold a cell this build writes, with its value tag in
    /// <paramref name="tag"/>; otherwise the refusal. A deleted or missing property is unknown, and a raw
    /// property, one of a type this build does not know, and the title, created and edited properties
    /// are read only.
    /// </summary>
    private static IResult? CheckProperty(DatabaseRecord record, string propertyId, out string? tag)
    {
        tag = null;
        foreach (var element in record.Properties)
        {
            if (element.Item is { } property)
            {
                if (property.Id != propertyId)
                    continue;
                if (property.Deleted == true)
                    break;

                tag = PropertyTypes.ValueTagOf(property.Type);
                return tag is null ? ReadOnlyCell(propertyId) : null;
            }

            if (element.Raw is { ValueKind: JsonValueKind.Object } raw
                && raw.TryGetProperty("id", out var rawId)
                && rawId.ValueKind == JsonValueKind.String
                && rawId.GetString() == propertyId)
            {
                return ReadOnlyCell(propertyId);
            }
        }

        return Results.BadRequest(new ErrorDto("unknown_property", $"No property '{propertyId}' in that database."));
    }

    private static string? TagOf(CellValue cell) => cell switch
    {
        TextCell text => text.Tag,
        NumberCell => ValueTags.Number,
        OptionCell option => option.Tag,
        MultiCell => ValueTags.Multi,
        DateCell => ValueTags.Date,
        CheckCell => ValueTags.Check,
        _ => null,
    };
}
