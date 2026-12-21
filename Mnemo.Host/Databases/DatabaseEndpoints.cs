using System.Globalization;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Identity;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Host.Contracts.Databases;
using Mnemo.Host.Library;
using Mnemo.Host.Notes;
using Mnemo.Host.Trash;
using Mnemo.Infrastructure.Services.Databases.Export;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Services.Notes.Trash;
using static Mnemo.Host.Contracts.Input;
using static Mnemo.Infrastructure.Services.Databases.Model.DatabaseNames;

namespace Mnemo.Host.Databases;

/// <summary>
/// Creating a database, reading it and its rows, adding a row, setting its cells, moving it and renaming
/// the database. A row is a note, so its content, favourite flag, emoji and deletion go through the note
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
        endpoints.MapPost("/api/databases", CreateAsync)
            .RequireNotesMigrated()
            .RequireLibraryReady()
            .RequireDatabaseCreation();

        endpoints.MapGet("/api/databases", ListAsync)
            .RequireNotesMigrated()
            .RequireLibraryReady();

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

            DatabaseRecord? before = null;
            var updated = await databases.UpdateAsync(id, current =>
            {
                before = current;
                return current with { Title = title };
            }, cancellationToken).ConfigureAwait(false);
            if (updated is null)
                return UnknownDatabase(id);

            var dto = await ToDtoAsync(updated, databases, notes, cancellationToken).ConfigureAwait(false);
            return Results.Ok(before is not null && SchemaPrevious.Describe(before, updated) is { } previous
                ? dto with { Previous = System.Text.Json.JsonSerializer.SerializeToElement(previous) }
                : dto);
        }).RequireNotesMigrated().RequireLibraryReady();

        endpoints.MapGet("/api/databases/{id}/rows", async (
            string id,
            HttpContext http,
            IDatabaseStore databases,
            CancellationToken cancellationToken) =>
        {
            var limit = int.MaxValue;
            if (http.Request.Query.TryGetValue("limit", out var raw)
                && (!int.TryParse(raw.ToString(), NumberStyles.None, CultureInfo.InvariantCulture, out limit) || limit is < 1 or > MaxRowLimit))
            {
                return Results.BadRequest(new ErrorDto("invalid_limit", $"The limit must be a whole number from 1 to {MaxRowLimit}."));
            }

            if (await databases.GetAsync(id, cancellationToken).ConfigureAwait(false) is not { } record)
                return UnknownDatabase(id);

            var rows = DatabaseTables.InFirstViewOrder(record, await databases.ListRowsAsync(id, cancellationToken).ConfigureAwait(false));
            http.Response.Headers[TotalCountHeader] = rows.Count.ToString(CultureInfo.InvariantCulture);
            return Results.Ok(rows.Take(limit).Select(row => DatabaseRowDto.FromModel(row, held: false)).ToList());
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

            var clear = new HashSet<string>(StringComparer.Ordinal);
            foreach (var propertyId in body.Clear ?? [])
            {
                if (CheckProperty(record, propertyId, out _) is { } clearRefusal)
                    return clearRefusal;
                if (cells?.ContainsKey(propertyId) == true)
                    return Results.BadRequest(new ErrorDto("invalid_request", $"'{propertyId}' is both given and cleared."));
                clear.Add(propertyId);
            }

            cells = PropertySettings.WithStatusDefaults(record, cells, clear);

            // Row notes carry no title of their own; screens show their placeholder.
            var note = new Note { Title = string.Empty };
            var result = await databases
                .CreateRowsAsync(id, [new NewRow(note, cells)], Blank(body.AfterRowId), Blank(body.BeforeRowId), Blank(body.ViewId), cancellationToken: cancellationToken)
                .ConfigureAwait(false);
            return result.IsSuccess
                ? Results.Ok(DatabaseRowDto.FromModel(result.Value![0], held: false))
                : Refuse(result.Failure!, id);
        }).RequireNotesMigrated().RequireLibraryReady();

        endpoints.MapPost("/api/databases/{id}/rows/{noteId}/duplicate", DuplicateRowAsync)
            .RequireNotesMigrated().RequireLibraryReady();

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
            if (CheckOptions(record, set) is { } optionRefusal)
                return optionRefusal;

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
            var previous = new List<CellPreviousDto>();
            try
            {
                updated = await databases.UpdateRowAsync(noteId, row =>
                {
                    var values = new Dictionary<string, CellValue>(row.Values, StringComparer.Ordinal);
                    foreach (var propertyId in clear)
                        values.Remove(propertyId);
                    foreach (var (propertyId, cell) in set ?? new Dictionary<string, CellValue>())
                        values[propertyId] = cell;
                    foreach (var propertyId in clear.Concat(set is null ? [] : set.Keys).Distinct(StringComparer.Ordinal))
                    {
                        row.Values.TryGetValue(propertyId, out var old);
                        values.TryGetValue(propertyId, out var next);
                        if (CellValueCodec.Normalize(old) != CellValueCodec.Normalize(next))
                            previous.Add(new CellPreviousDto(noteId, propertyId, old is null ? null : DatabaseDto.ParseJson(CellValueCodec.Encode(old))));
                    }

                    return row with { Values = values };
                }, cancellationToken).ConfigureAwait(false);
            }
            catch (ArgumentException)
            {
                return Results.BadRequest(new ErrorDto("database_cell_readonly", "A cell of that kind cannot be written."));
            }

            return updated is null
                ? UnknownRow(noteId)
                : Results.Ok((await ToDtoAsync(updated, trash, cancellationToken).ConfigureAwait(false)) with { Previous = previous });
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

            if (Blank(body.ViewId) is { } viewId)
            {
                var placed = await databases
                    .PlaceRowAsync(noteId, viewId, Blank(body.AfterRowId), Blank(body.BeforeRowId), cancellationToken)
                    .ConfigureAwait(false);
                return await AnswerPlacedAsync(placed, id, trash, cancellationToken).ConfigureAwait(false);
            }

            var result = await databases
                .MoveRowAsync(noteId, Blank(body.AfterRowId), Blank(body.BeforeRowId), cancellationToken)
                .ConfigureAwait(false);
            return result.IsSuccess
                ? Results.Ok(await ToDtoAsync(result.Value!, trash, cancellationToken).ConfigureAwait(false))
                : Refuse(result.Failure!, id);
        }).RequireNotesMigrated().RequireLibraryReady();

        endpoints.MapPut("/api/databases/{id}/rows/{noteId}/position/restore", async (
            string id,
            string noteId,
            RestoreRowPlaceDto body,
            IDatabaseStore databases,
            INoteTrashStore trash,
            CancellationToken cancellationToken) =>
        {
            if (Blank(body.ViewId) is not { } viewId)
                return Results.BadRequest(new ErrorDto("invalid_request", "A view id is needed."));
            if (body.Set is not null && !SortKeys.IsValid(body.Set))
                return Results.BadRequest(new ErrorDto("database_position_invalid", "The place to put back is not a valid key."));
            if (await databases.GetAsync(id, cancellationToken).ConfigureAwait(false) is null)
                return UnknownDatabase(id);
            if (await databases.GetRowDatabaseIdAsync(noteId, cancellationToken).ConfigureAwait(false) != id)
                return UnknownRow(noteId);

            var placed = await databases.RestoreRowPlaceAsync(noteId, viewId, body.Expect, body.Set, cancellationToken).ConfigureAwait(false);
            return await AnswerPlacedAsync(placed, id, trash, cancellationToken).ConfigureAwait(false);
        }).RequireNotesMigrated().RequireLibraryReady();

        endpoints.MapPost("/api/databases/{id}/duplicate", DuplicateAsync)
            .RequireNotesMigrated()
            .RequireLibraryReady()
            .RequireDatabaseCreation();

        endpoints.MapPost("/api/databases/{id}/trash", TrashAsync)
            .RequireNotesMigrated()
            .RequireLibraryReady()
            .RequireTrash();

        endpoints.MapPost("/api/databases/{id}/rows/trash", TrashRowsAsync)
            .RequireNotesMigrated()
            .RequireLibraryReady()
            .RequireTrash();

        endpoints.MapDatabaseBatch();
        endpoints.MapDatabaseSchemaRestore();
        endpoints.MapDatabaseCsvImport();
        endpoints.MapDatabaseSchema();
    }

    /// <summary>The most rows one request moves to the trash. Each row takes about four commits.</summary>
    internal const int MaxTrashRows = 1000;

    /// <summary>The most rows one read of a database's rows may ask for with <c>limit</c>.</summary>
    internal const int MaxRowLimit = 1000;

    /// <summary>Carries the number of rows the database has, whatever <c>limit</c> cut the body to.</summary>
    internal const string TotalCountHeader = "X-Total-Count";

    /// <summary>
    /// Copies a row: a new note with the title, emoji, cover, tags and body of the source, the same cells,
    /// and a place right after the source. A database the row's page holds is copied with it. The copy is not
    /// a favourite. A row whose note the trash holds, or whose note is not on this device, is refused. The
    /// held check is best effort: the trash can take the row between the check and the write.
    /// </summary>
    private static async Task<IResult> DuplicateRowAsync(
        string id,
        string noteId,
        IDatabaseStore databases,
        INoteTrashStore trash,
        ISyncEnabled sync,
        CancellationToken cancellationToken)
    {
        if (await databases.GetAsync(id, cancellationToken).ConfigureAwait(false) is null)
            return UnknownDatabase(id);
        if (await databases.GetRowDatabaseIdAsync(noteId, cancellationToken).ConfigureAwait(false) != id)
            return UnknownRow(noteId);
        if ((await trash.HeldNoteIdsAsync(cancellationToken).ConfigureAwait(false)).ContainsKey(noteId))
            return Results.Conflict(new ErrorDto("database_row_held", "A row in the trash cannot be duplicated."));
        if (await DatabaseCreationGate.RefuseCopyAsync(sync, databases, noteId, cancellationToken).ConfigureAwait(false) is { } refusal)
            return refusal;

        var result = await databases.CopyRowAsync(id, noteId, cancellationToken).ConfigureAwait(false);
        if (result.Failure?.Kind == DatabaseFailureKind.RowMissing)
            return UnknownRow(noteId);
        return result.IsSuccess
            ? Results.Ok(DatabaseRowDto.FromModel(result.Value!, held: false))
            : Refuse(result.Failure!, id);
    }

    private static async Task<IResult> DuplicateAsync(
        string id,
        DuplicateDatabaseDto body,
        IDatabaseStore databases,
        CancellationToken cancellationToken)
    {
        if (Blank(body.HostNoteId) is not { } hostNoteId)
            return Results.BadRequest(new ErrorDto("database_host_required", "The copy needs the note that will hold it."));

        var result = await databases.CopyAsync(id, hostNoteId, cancellationToken).ConfigureAwait(false);
        return result.IsSuccess ? Results.Ok(new DatabaseCopyDto(result.Value!)) : Refuse(result.Failure!, id);
    }

    /// <summary>
    /// Moves a database to the trash once its block is out of its note. The answer has no entries when the note
    /// still has the block, or when nothing was ever put in the database.
    /// </summary>
    private static async Task<IResult> TrashAsync(string id, IDatabaseStore databases, ITrashService trash, CancellationToken cancellationToken)
    {
        if (await databases.GetAsync(id, cancellationToken).ConfigureAwait(false) is null)
            return UnknownDatabase(id);

        var action = await DatabaseTrash.TakeAsync(databases, trash, id).ConfigureAwait(false);
        return Results.Ok(action is null ? new TrashActionDto(string.Empty, [], 0) : TrashActionDto.FromModel(action));
    }

    private static async Task<IResult> ListAsync(
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken)
    {
        var records = await databases.ListAsync(cancellationToken).ConfigureAwait(false);
        var live = await databases.ListLiveAsync([.. records.Select(record => record.Id)], cancellationToken).ConfigureAwait(false);

        var items = new List<DatabaseListItemDto>(records.Count);
        foreach (var record in records.OrderByDescending(record => record.UpdatedAt).ThenBy(record => record.Id, StringComparer.Ordinal))
        {
            var title = record.Title;
            if (record.Placement == PlacementPage)
                title = (await notes.GetNoteAsync(record.HostNoteId).ConfigureAwait(false))?.Title ?? string.Empty;

            items.Add(new DatabaseListItemDto(record.Id, title, record.Placement, record.HostNoteId, live.Contains(record.Id), record.UpdatedAt));
        }

        return Results.Ok(items);
    }

    /// <summary>
    /// Moves rows of one database to the trash in one action, so one Undo restores them together. Every
    /// id must be a row of the database, or nothing is trashed. A row the trash already holds, on its own
    /// or through its folder, is left out and listed. Once the request is valid the trashing runs to the
    /// end whatever the client does, so an aborted request cannot leave a batch nobody was told about.
    /// </summary>
    private static async Task<IResult> TrashRowsAsync(
        string id,
        TrashDatabaseRowsDto body,
        IDatabaseStore databases,
        INoteService notes,
        INoteTrashStore heldStore,
        ITrashService trash,
        ILoggerService logger,
        CancellationToken cancellationToken)
    {
        var requested = body.NoteIds;
        if (requested is null || requested.Any(string.IsNullOrWhiteSpace))
            return Results.BadRequest(new ErrorDto("invalid_request", "Every row id must be named."));

        var noteIds = requested.Distinct(StringComparer.Ordinal).ToList();
        if (noteIds.Count is 0 or > MaxTrashRows)
            return Results.BadRequest(new ErrorDto("invalid_request", $"Name between 1 and {MaxTrashRows} rows."));
        if (body.Expect?.Values.Any(wanted => wanted is not { Values: not null, Title: not null }) == true)
            return Results.BadRequest(new ErrorDto("invalid_request", "An expected row needs its values and its title."));

        if (await databases.GetAsync(id, cancellationToken).ConfigureAwait(false) is null)
            return UnknownDatabase(id);

        // A row that is not a row of this database any more (purged, or moved) is skipped like a held one,
        // so one stale id never stops the rest.
        var members = await databases.ListMemberRowIdsAsync(id, noteIds, cancellationToken).ConfigureAwait(false);
        var held = await heldStore.HeldNoteIdsAsync(cancellationToken).ConfigureAwait(false);
        var skipped = noteIds.Where(noteId => !members.Contains(noteId) || held.ContainsKey(noteId)).ToList();
        var toTrash = noteIds.Where(noteId => members.Contains(noteId) && !held.ContainsKey(noteId)).ToList();

        var changed = new List<string>();
        if (body.Expect is { Count: > 0 } expect)
        {
            foreach (var noteId in toTrash.ToList())
            {
                if (!expect.TryGetValue(noteId, out var wanted))
                    continue;
                var row = await databases.GetRowAsync(noteId, cancellationToken).ConfigureAwait(false);
                if (row is null || !HoldsCells(row, wanted.Values!) || row.Title.Trim() != wanted.Title!.Trim() || await WasWrittenInAsync(notes, noteId).ConfigureAwait(false))
                {
                    changed.Add(noteId);
                    toTrash.Remove(noteId);
                }
            }
        }

        if (toTrash.Count == 0)
            return Results.Ok(new TrashDatabaseRowsResultDto(new TrashActionDto(string.Empty, [], 0), skipped, changed));

        try
        {
            var action = await trash
                .DeleteAsync([.. toTrash.Select(noteId => new TrashDeleteRequest(NoteTrashSource.TrashKind, noteId))], CancellationToken.None)
                .ConfigureAwait(false);
            return Results.Ok(new TrashDatabaseRowsResultDto(TrashActionDto.FromModel(action), skipped, changed));
        }
        catch (Exception ex) when (ex.Data[TrashAction.ReachedKey] is TrashAction reached)
        {
            // The rows before the failing one are in the trash. Answer with them so the caller keeps the batch id.
            logger.Error("Databases", $"Trashing rows of database {id} failed after {reached.Entries.Count} rows.", ex);
            var failed = toTrash.Count - reached.Entries.Count - reached.SkippedCount;
            return Results.Ok(new TrashDatabaseRowsResultDto(TrashActionDto.FromModel(reached) with { FailedCount = failed }, skipped, changed));
        }
    }

    /// <summary>Whether the page's text was saved after the note was made. A note starts at version 1 and only a save of its text adds to it.</summary>
    private static async Task<bool> WasWrittenInAsync(INoteService notes, string noteId) =>
        await notes.GetNoteAsync(noteId).ConfigureAwait(false) is { Ver: > 1 };

    /// <summary>Whether the row's cells are exactly <paramref name="wanted"/>, an empty cell counting as none.</summary>
    private static bool HoldsCells(DatabaseRow row, Dictionary<string, JsonElement> wanted) =>
        row.Values.Keys.Union(wanted.Keys, StringComparer.Ordinal).All(propertyId =>
            CellValueCodec.Normalize(row.Values.GetValueOrDefault(propertyId))
            == CellValueCodec.Normalize(wanted.TryGetValue(propertyId, out var cell) ? CellValueCodec.Decode(cell) : null));

    /// <summary>
    /// Makes a database with one Table view, the Name property and no rows. A
    /// <c>page</c> database also makes its host note, holding a single database block, so it is live at
    /// once. An <c>inline</c> database leaves its host's body alone: the editor adds the block, and the
    /// database is not live until then. The view's name and the Name property's name are stored empty and
    /// the web shows its translated default for each.
    /// </summary>
    private static async Task<IResult> CreateAsync(
        CreateDatabaseDto body,
        IDatabaseStore databases,
        INoteService notes,
        INoteFolderService folderService,
        CancellationToken cancellationToken)
    {
        var placement = Blank(body.Placement);
        if (placement is not (PlacementPage or PlacementInline))
            return Results.BadRequest(new ErrorDto("database_placement_invalid", "The placement must be 'page' or 'inline'."));

        var parentNoteId = Blank(body.ParentNoteId);
        if (parentNoteId is not null)
        {
            if (placement != PlacementPage)
                return Results.BadRequest(new ErrorDto("database_parent_page_only", "Only a page database can go under a parent note."));
            if (Blank(body.FolderId) is not null)
                return Results.BadRequest(new ErrorDto("database_parent_and_folder", "Name a parent note or a folder, not both."));
        }

        var databaseId = Guid.NewGuid().ToString();
        Note? newHost = null;
        string hostNoteId;
        if (placement == PlacementPage)
        {
            var folderId = Blank(body.FolderId);
            if (parentNoteId is not null)
            {
                // The write checks the parent again inside its transaction; this read supplies the folder.
                if (await notes.GetNoteAsync(parentNoteId).ConfigureAwait(false) is not { } parent)
                    return Results.BadRequest(new ErrorDto("unknown_note", $"No note '{parentNoteId}'."));
                folderId = parent.FolderId;
            }
            else if (folderId is not null)
            {
                var folders = await folderService.GetAllFoldersAsync().ConfigureAwait(false);
                if (!folders.Any(f => f.FolderId == folderId))
                    return Results.BadRequest(new ErrorDto("unknown_folder", $"No note folder '{folderId}'."));
            }

            var existing = await notes.GetAllNoteSummariesAsync().ConfigureAwait(false);
            newHost = new Note
            {
                Title = Blank(body.Title) ?? string.Empty,
                FolderId = folderId,
                ParentNoteId = parentNoteId,
                Order = NoteTree.NextNoteOrder(existing, folderId),
                Blocks =
                [
                    new Block
                    {
                        Type = BlockType.Database,
                        Payload = new DatabasePayload(databaseId),
                        Spans = [InlineSpan.Plain(string.Empty)],
                    },
                ],
            };
            hostNoteId = newHost.NoteId;
        }
        else
        {
            if (Blank(body.HostNoteId) is not { } requestedHost)
                return Results.BadRequest(new ErrorDto("database_host_required", "An inline database needs the note that holds it."));
            hostNoteId = requestedHost;
        }

        var record = NewDatabase(databaseId, hostNoteId, placement, placement == PlacementPage ? string.Empty : Blank(body.Title) ?? string.Empty);
        var result = await databases
            .CreateAsync(record, newHost, [], cancellationToken: cancellationToken)
            .ConfigureAwait(false);
        if (!result.IsSuccess)
            return Refuse(result.Failure!, databaseId);

        var created = result.Value!;
        return Results.Ok(new DatabaseCreatedDto(
            await ToDtoAsync(created.Database, databases, notes, cancellationToken).ConfigureAwait(false),
            created.Database.HostNoteId,
            created.Rows.Select(row => DatabaseRowDto.FromModel(row, held: false)).ToList()));
    }

    /// <summary>
    /// The record for a new database: the Name property under its reserved id and one Table view showing
    /// it. Names are left empty for the web to fill with its own words.
    /// </summary>
    private static DatabaseRecord NewDatabase(string id, string hostNoteId, string placement, string title)
    {
        var viewId = new SidGenerator().Next(new HashSet<string>(StringComparer.Ordinal) { TitlePropertyId }, ItemIdLength);
        var view = new DatabaseView(viewId)
        {
            Name = string.Empty,
            Layout = Layouts.Table,
            Order = SortKeys.Between(null, null),
            Filters = [],
            Sorts = [],
            Visible = [TitlePropertyId],
            Widths = new Dictionary<string, double>(),
            OpenIn = OpenModes.Peek,
        };
        var name = new DatabaseProperty(TitlePropertyId)
        {
            Name = string.Empty,
            Type = PropertyTypes.Title,
            Config = new PropertyConfig(),
        };
        return new DatabaseRecord(id, hostNoteId, placement, title, [Element<DatabaseProperty>.Of(name)], [Element<DatabaseView>.Of(view)], default, default);
    }

    internal static IResult UnknownDatabase(string id) =>
        Results.NotFound(new ErrorDto("unknown_database", $"No database '{id}'."));

    private static IResult UnknownRow(string noteId) =>
        Results.NotFound(new ErrorDto("unknown_row", $"No row '{noteId}' in that database."));

    private static IResult ReadOnlyCell(string propertyId) =>
        Results.BadRequest(new ErrorDto("database_cell_readonly", $"The cell for property '{propertyId}' cannot be written."));

    /// <summary>Maps a store refusal to the response a client reads by its code.</summary>
    internal static IResult Refuse(DatabaseFailure failure, string databaseId) => failure.Kind switch
    {
        DatabaseFailureKind.BatchInvalid => Results.BadRequest(new ErrorDto(failure.Code ?? "invalid_request", failure.Message)),
        DatabaseFailureKind.DatabaseMissing => UnknownDatabase(databaseId),
        DatabaseFailureKind.RowMissing => Results.NotFound(new ErrorDto("unknown_row", failure.Message)),
        DatabaseFailureKind.ViewMissing => Results.NotFound(new ErrorDto("unknown_view", failure.Message)),
        DatabaseFailureKind.RowMoved => Results.Conflict(new ErrorDto("database_row_moved", failure.Message)),
        DatabaseFailureKind.IdTaken => Results.Conflict(new ErrorDto("database_exists", failure.Message)),
        DatabaseFailureKind.ParentUnavailable => Results.BadRequest(new ErrorDto("unknown_note", failure.Message)),
        DatabaseFailureKind.HostUnavailable => Results.Conflict(new ErrorDto("database_host_unavailable", "The page that holds this database is missing or in the trash.")),
        DatabaseFailureKind.NeighbourNotInDatabase => Results.BadRequest(new ErrorDto("database_neighbour_missing", failure.Message)),
        DatabaseFailureKind.NeighboursOutOfOrder => Results.BadRequest(new ErrorDto("database_position_invalid", failure.Message)),
        _ => Results.Json(new ErrorDto("database_failed", "The database could not be changed."), statusCode: StatusCodes.Status500InternalServerError),
    };

    internal static async Task<DatabaseDto> ToDtoAsync(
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

    private static async Task<IResult> AnswerPlacedAsync(DatabaseResult<RowPlaced> placed, string id, INoteTrashStore trash, CancellationToken cancellationToken) =>
        placed.IsSuccess
            ? Results.Ok(new DatabaseRowPlacedDto(await ToDtoAsync(placed.Value!.Row, trash, cancellationToken).ConfigureAwait(false), placed.Value.PreviousKey))
            : Refuse(placed.Failure!, id);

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

            if (CellValueCodec.TagOf(cell) != tag)
            {
                refusal = Results.BadRequest(new ErrorDto("database_cell_type", $"The cell for property '{propertyId}' must be a '{tag}' cell."));
                return null;
            }

            if (cell is TextCell { Value.Length: > DatabaseBatchEndpoints.MaxTextCell })
            {
                refusal = Results.BadRequest(new ErrorDto("database_cell_too_long", $"A text cell holds at most {DatabaseBatchEndpoints.MaxTextCell} characters."));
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
        var found = DatabaseSchemaEndpoints.Find(record.Properties, propertyId, p => p.Id);
        if (found.Kind == DatabaseSchemaEndpoints.FoundKind.Raw)
            return ReadOnlyCell(propertyId);

        if (found.Kind == DatabaseSchemaEndpoints.FoundKind.Item && record.Properties[found.Index].Item is { Deleted: not true } property)
        {
            tag = PropertyTypes.ValueTagOf(property.Type);
            return tag is null ? ReadOnlyCell(propertyId) : null;
        }

        return Results.BadRequest(new ErrorDto("unknown_property", $"No property '{propertyId}' in that database."));
    }

    /// <summary>
    /// Refuses a select, status or multi cell that names an option the property does not list. A deleted
    /// option still counts as listed: deleting is a soft delete and cells keep their ids, so a cell that
    /// holds one stays editable and an undo can put it back.
    /// </summary>
    private static IResult? CheckOptions(DatabaseRecord record, Dictionary<string, CellValue>? cells)
    {
        if (cells is null)
            return null;

        foreach (var (propertyId, cell) in cells)
        {
            var ids = cell switch
            {
                OptionCell { OptionId.Length: > 0 } option => [option.OptionId],
                MultiCell multi => multi.OptionIds,
                _ => (IReadOnlyList<string>)[],
            };
            if (ids.Count == 0)
                continue;

            var listed = DatabaseSchemaEndpoints.Find(record.Properties, propertyId, p => p.Id) is { Kind: DatabaseSchemaEndpoints.FoundKind.Item } found
                ? (record.Properties[found.Index].Item?.Config?.Options ?? []).Select(e => e.Item?.Id).ToHashSet(StringComparer.Ordinal)
                : [];
            if (ids.FirstOrDefault(id => !listed.Contains(id)) is { } unknown)
                return Results.BadRequest(new ErrorDto("database_option_unknown", $"'{unknown}' is not an option of property '{propertyId}'."));
        }

        return null;
    }
}
