using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Routing;
using Mnemo.Host.Contracts;
using Mnemo.Host.Contracts.Databases;
using Mnemo.Host.Library;
using Mnemo.Host.Notes;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Core.Services;
using static Mnemo.Host.Contracts.Input;
using static Mnemo.Infrastructure.Services.Databases.Model.DatabaseNames;

namespace Mnemo.Host.Databases;

/// <summary>
/// <c>POST /api/databases/{id}/cells/batch</c>: many cell, title and row changes of one database in one
/// transaction. A forward write (paste, fill, clear, bulk edit) is unguarded and refused whole when any item
/// is invalid. An undo or redo sends <c>guarded: true</c> and each cell's <c>expect</c>, so every stale case
/// becomes a skip with a reason and the rest is applied.
/// </summary>
public static class DatabaseBatchEndpoints
{
    /// <summary>The most bytes of JSON the route reads. A forward write is capped lower by its caller, so its undo fits.</summary>
    internal const long MaxBodyBytes = 24L * 1024 * 1024;

    /// <summary>The most rows one call touches, existing and new.</summary>
    internal const int MaxRows = 5_000;

    /// <summary>The most rows one call creates.</summary>
    internal const int MaxNewRows = 1_000;

    /// <summary>The most cells (set and cleared) one call writes.</summary>
    internal const int MaxCells = 100_000;

    /// <summary>The most options one call mints.</summary>
    internal const int MaxNewOptions = DatabaseBatch.MaxMintedOptions;

    /// <summary>The longest option name, as on the schema routes.</summary>
    internal const int MaxOptionName = 200;

    /// <summary>The longest text, url, email or phone cell a forward write may store.</summary>
    internal const int MaxTextCell = 10_000;

    /// <summary>The most changed rows an answer carries. Above it the client reads the rows list once.</summary>
    internal const int MaxAnswerRows = 1_000;

    private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);

    public static void MapDatabaseBatch(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/databases/{id}/cells/batch", ApplyAsync)
            .RequireNotesMigrated()
            .RequireLibraryReady();
    }

    private static async Task<IResult> ApplyAsync(
        string id,
        HttpRequest request,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken)
    {
        // Read by hand so the cap is set before binding reads the body.
        var sizeLimit = request.HttpContext.Features.Get<IHttpMaxRequestBodySizeFeature>();
        if (sizeLimit is { IsReadOnly: false })
            sizeLimit.MaxRequestBodySize = MaxBodyBytes;
        if (request.ContentLength > MaxBodyBytes)
            return TooLarge();
        if (!request.HasJsonContentType())
            return Results.BadRequest(new ErrorDto("invalid_request", "Expected a JSON body."));

        DatabaseBatchDto? body;
        try
        {
            body = await request.ReadFromJsonAsync<DatabaseBatchDto>(Web, cancellationToken).ConfigureAwait(false);
        }
        catch (BadHttpRequestException ex) when (ex.StatusCode == StatusCodes.Status413PayloadTooLarge)
        {
            return TooLarge();
        }
        catch (JsonException)
        {
            return Results.BadRequest(new ErrorDto("invalid_request", "The body is not a batch of cell changes."));
        }

        if (body is null)
            return Results.BadRequest(new ErrorDto("invalid_request", "The body is not a batch of cell changes."));

        var guarded = body.Guarded == true;
        if (ReadBatch(body, guarded, out var batch) is { } refusal)
            return refusal;

        if (await databases.GetAsync(id, cancellationToken).ConfigureAwait(false) is null)
            return DatabaseEndpoints.UnknownDatabase(id);

        var result = await databases.ApplyBatchAsync(id, batch!, cancellationToken).ConfigureAwait(false);
        if (!result.IsSuccess)
            return DatabaseEndpoints.Refuse(result.Failure!, id);

        var done = result.Value!;
        var tooMany = done.Rows.Count > MaxAnswerRows;
        return Results.Ok(new DatabaseBatchResultDto(
            tooMany ? [] : [.. done.Rows.Select(row => DatabaseRowDto.FromModel(row, held: false))],
            done.Created,
            [.. done.Previous.Select(ToDto)],
            [.. done.Skipped.Select(skip => new BatchSkipDto(skip.NoteId, skip.PropertyId, skip.Reason))],
            done.Database is { } record
                ? await DatabaseEndpoints.ToDtoAsync(record, databases, notes, cancellationToken).ConfigureAwait(false)
                : null,
            tooMany ? true : null));
    }

    private static IResult TooLarge() =>
        Results.Json(new ErrorDto("body_too_large", "The request is too large."), statusCode: StatusCodes.Status413PayloadTooLarge);

    private static CellPreviousDto ToDto(BatchPrevious previous)
    {
        JsonElement? value = previous.PropertyId == TitlePropertyId
            ? JsonSerializer.SerializeToElement(previous.Title ?? string.Empty)
            : previous.Value is { } cell ? DatabaseDto.ParseJson(CellValueCodec.Encode(cell)) : null;
        return new CellPreviousDto(previous.NoteId, previous.PropertyId, value);
    }

    /// <summary>Checks the shape and the limits of a request, and decodes it. A refusal means nothing was read into the model.</summary>
    private static IResult? ReadBatch(DatabaseBatchDto body, bool guarded, out DatabaseBatch? batch)
    {
        batch = null;
        var writes = new List<BatchWrite>(body.Writes?.Count ?? 0);
        var seen = new HashSet<string>(StringComparer.Ordinal);
        long cells = 0;
        foreach (var write in body.Writes ?? [])
        {
            if (write is null || string.IsNullOrWhiteSpace(write.NoteId) || !seen.Add(write.NoteId))
                return Invalid("Every write names a different row.");
            if (ReadCellMap(write.Set, guarded, out var set) is { } setRefusal)
                return setRefusal;
            if (write.Clear?.Any(string.IsNullOrWhiteSpace) == true)
                return Invalid("A cleared property needs an id.");

            Dictionary<string, CellValue?>? expect = null;
            var hasExpectTitle = false;
            string? expectTitle = null;
            if (write.Expect is not null)
            {
                expect = new Dictionary<string, CellValue?>(write.Expect.Count, StringComparer.Ordinal);
                foreach (var (key, element) in write.Expect)
                {
                    if (key == TitlePropertyId)
                    {
                        if (element.ValueKind is not (JsonValueKind.String or JsonValueKind.Null))
                            return Invalid("An expected title is text.");
                        hasExpectTitle = true;
                        expectTitle = element.ValueKind == JsonValueKind.String ? element.GetString() : null;
                    }
                    else
                    {
                        expect[key] = element.ValueKind == JsonValueKind.Null ? null : CellValueCodec.Decode(element);
                    }
                }
            }

            cells += (set?.Count ?? 0) + (write.Clear?.Count ?? 0);
            writes.Add(new BatchWrite(write.NoteId, set, write.Clear, write.Title, expect, hasExpectTitle, expectTitle));
        }

        BatchNewRows? newRows = null;
        if (body.NewRows is { } requested)
        {
            if (guarded)
                return Invalid("A guarded batch does not create rows.");
            var rows = new List<BatchNewRow>(requested.Rows?.Count ?? 0);
            foreach (var row in requested.Rows ?? [])
            {
                if (row is null)
                    return Invalid("A new row is missing.");
                if (ReadCellMap(row.Set, guarded, out var set) is { } rowRefusal)
                    return rowRefusal;
                cells += set?.Count ?? 0;
                rows.Add(new BatchNewRow(row.Title, set, row.Clear));
            }

            if (rows.Count > MaxNewRows)
                return Invalid($"A batch creates at most {MaxNewRows} rows.");
            newRows = new BatchNewRows(Blank(requested.AfterRowId), rows, Blank(requested.ViewId));
        }

        Dictionary<string, IReadOnlyList<BatchNewOption>>? newOptions = null;
        var optionCount = 0;
        if (body.NewOptions is not null)
        {
            newOptions = new Dictionary<string, IReadOnlyList<BatchNewOption>>(body.NewOptions.Count, StringComparer.Ordinal);
            foreach (var (propertyId, options) in body.NewOptions)
            {
                var list = new List<BatchNewOption>(options.Count);
                foreach (var option in options)
                {
                    var name = Blank(option?.Name);
                    if (name is null || name.Length > MaxOptionName)
                        return Invalid($"An option name is required and at most {MaxOptionName} characters.");
                    list.Add(new BatchNewOption(name, Blank(option!.Color)));
                }

                optionCount += list.Count;
                newOptions[propertyId] = list;
            }
        }

        if (writes.Count + (newRows?.Rows.Count ?? 0) > MaxRows)
            return Invalid($"A batch touches at most {MaxRows} rows.");
        if (cells > MaxCells)
            return Invalid($"A batch writes at most {MaxCells} cells.");
        if (optionCount > MaxNewOptions)
            return Invalid($"A batch mints at most {MaxNewOptions} options.");

        batch = new DatabaseBatch(writes, newRows, newOptions, guarded);
        return null;
    }

    private static IResult? ReadCellMap(Dictionary<string, JsonElement>? requested, bool guarded, out Dictionary<string, BatchCell>? cells)
    {
        cells = null;
        if (requested is null or { Count: 0 })
            return null;

        cells = new Dictionary<string, BatchCell>(requested.Count, StringComparer.Ordinal);
        foreach (var (propertyId, element) in requested)
        {
            var cell = CellValueCodec.Decode(element);
            if (!guarded && cell is TextCell { Value.Length: > MaxTextCell })
                return Invalid($"A text cell holds at most {MaxTextCell} characters.", "database_cell_too_long");

            List<string>? names = null;
            if (element.ValueKind == JsonValueKind.Object)
            {
                if (element.TryGetProperty("optionName", out var one) && one.ValueKind == JsonValueKind.String && one.GetString() is { Length: > 0 } single)
                    names = [single];
                else if (element.TryGetProperty("optionNames", out var many) && many.ValueKind == JsonValueKind.Array)
                {
                    names = [];
                    foreach (var item in many.EnumerateArray())
                    {
                        if (item.ValueKind != JsonValueKind.String || item.GetString() is not { Length: > 0 } text)
                            return Invalid("An option name is text.");
                        names.Add(text);
                    }
                }
            }

            if (names?.Any(name => name.Length > MaxOptionName) == true)
                return Invalid($"An option name is at most {MaxOptionName} characters.");
            cells[propertyId] = new BatchCell(cell with { Extra = null }, names);
        }

        return null;
    }

    private static IResult Invalid(string message, string code = "invalid_request") =>
        Results.BadRequest(new ErrorDto(code, message));
}
