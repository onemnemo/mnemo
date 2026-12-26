using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Models.Mindmap;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Host.Lifecycle;
using Mnemo.Host.Trash;
using Mnemo.Infrastructure.Services.Mindmap;
using Mnemo.Infrastructure.Services.Mindmap.Trash;
using Mnemo.Infrastructure.Services.Notes.Markdown;
using static Mnemo.Host.Contracts.Input;

namespace Mnemo.Host.Mindmap;

public static class MindmapEndpoints
{
    private const string DefaultTitle = "Untitled map";
    // The find bar counts every hit so the count stops being exact past this limit.
    private const int FindLimit = 500;
    private const string OutlineContentType = "text/markdown; charset=utf-8";
    private const string LogCategory = "Mindmap.Export";

    private static readonly IReadOnlyDictionary<string, string> EmptyIds =
        new Dictionary<string, string>(StringComparer.Ordinal);

    public static void MapMindmaps(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/mindmaps", async (IMindmapService maps, CancellationToken cancellationToken) =>
        {
            var listed = await maps.ListAsync(cancellationToken).ConfigureAwait(false);
            return listed.IsSuccess && listed.Value is not null
                ? MindmapJson.Ok(listed.Value)
                : ServerError(listed.ErrorMessage, "The mindmap library could not be read.");
        });

        endpoints.MapGet("/api/mindmaps/{id}", async (string id, IMindmapService maps, CancellationToken cancellationToken) =>
        {
            var loaded = await maps.GetAsync(id, cancellationToken).ConfigureAwait(false);
            if (!loaded.IsSuccess)
                // A 500 would make the client retry a read that cannot succeed.
                return IsMissing(loaded.ErrorMessage, id)
                    ? UnknownMap(id)
                    : ServerError(loaded.ErrorMessage, $"Mindmap '{id}' could not be read.");
            return loaded.Value is null ? UnknownMap(id) : MindmapJson.Ok(loaded.Value);
        });

        endpoints.MapPost("/api/mindmaps", async (HttpRequest request, IMindmapService maps, CancellationToken cancellationToken) =>
        {
            var (ok, body, error) = await MindmapJson.ReadAsync<CreateMindmapDto>(request.Body, cancellationToken).ConfigureAwait(false);
            if (!ok)
                return error!;

            var title = Blank(body!.Title) ?? DefaultTitle;

            // Every layout algorithm starts from a root so a new map needs one.
            var created = await maps.CreateAsync(
                title,
                outline: new[] { new MindmapNodeSpec { Text = title } },
                layoutAlgorithm: Blank(body.LayoutAlgorithm),
                templateId: Blank(body.TemplateId),
                folderId: Blank(body.FolderId),
                cancellationToken).ConfigureAwait(false);

            return created.IsSuccess && created.Value is not null
                ? MindmapJson.Ok(created.Value)
                : ServerError(created.ErrorMessage, "The mindmap could not be created.");
        });

        endpoints.MapPut("/api/mindmaps/{id}/title", async (string id, HttpRequest request, IMindmapService maps, CancellationToken cancellationToken) =>
        {
            var (ok, body, error) = await MindmapJson.ReadAsync<RenameMindmapDto>(request.Body, cancellationToken).ConfigureAwait(false);
            if (!ok)
                return error!;

            var title = Blank(body!.Title);
            if (title is null)
                return Results.BadRequest(new ErrorDto("invalid_name", "A map title is required."));

            // Renames answer like an edit batch so the client pushes one undo entry for them.
            var renamed = await maps.RenameAsync(id, title, cancellationToken).ConfigureAwait(false);
            if (!renamed.IsSuccess || renamed.Value is null)
                return ServerError(renamed.ErrorMessage, $"Mindmap '{id}' could not be renamed.");
            return renamed.Value.Success ? MindmapJson.Ok(Committed(renamed.Value)) : Rejected(renamed.Value);
        });

        endpoints.MapPost("/api/mindmaps/{id}/duplicate", async (string id, HttpRequest request, IMindmapService maps, CancellationToken cancellationToken) =>
        {
            var (ok, body, error) = await MindmapJson.ReadAsync<DuplicateMindmapDto>(request.Body, cancellationToken).ConfigureAwait(false);
            if (!ok)
                return error!;

            var loaded = await maps.GetAsync(id, cancellationToken).ConfigureAwait(false);
            if (loaded.Value is null)
                return UnknownMap(id);

            var title = Blank(body!.Title) ?? $"{loaded.Value.Title} copy";
            var duplicated = await maps.DuplicateAsync(id, title, cancellationToken).ConfigureAwait(false);
            return duplicated.IsSuccess && duplicated.Value is not null
                ? MindmapJson.Ok(duplicated.Value)
                : ServerError(duplicated.ErrorMessage, $"Mindmap '{id}' could not be duplicated.");
        });

        // The answer carries the trash batch id that Undo needs.
        endpoints.MapDelete("/api/mindmaps/{id}", async (string id, ITrashService trash, CancellationToken cancellationToken) =>
        {
            var action = await trash
                .DeleteAsync([new TrashDeleteRequest(MindmapTrashSource.TrashKind, id)], cancellationToken)
                .ConfigureAwait(false);

            return action.Entries.Count == 0
                ? UnknownMap(id)
                : Results.Ok(TrashActionDto.FromModel(action));
        }).RequireTrash();

        endpoints.MapGet("/api/mindmaps/{id}/find", async (string id, string? q, IMindmapService maps, CancellationToken cancellationToken) =>
        {
            var found = await maps.FindInMapAsync(id, q ?? string.Empty, FindLimit, cancellationToken).ConfigureAwait(false);
            if (!found.IsSuccess || found.Value is null)
                return IsMissing(found.ErrorMessage, id)
                    ? UnknownMap(id)
                    : ServerError(found.ErrorMessage, $"Mindmap '{id}' could not be searched.");

            return MindmapJson.Ok(new MindmapFindResultDto(
                found.Value.Revision,
                found.Value.Hits.Select(h => new MindmapFindHitDto(h.ElementId, h.Text, h.Path)).ToList()));
        });

        // The grant is in the query because this is a GET.
        endpoints.MapGet("/api/mindmaps/{id}/outline", (
            string id,
            string? grant,
            IMindmapService maps,
            ExportGrants grants,
            ISettingsService settings,
            ILoggerService logger,
            CancellationToken cancellationToken) =>
            OutlineAsync(id, grant, maps, grants, settings, logger, cancellationToken));

        endpoints.MapPost("/api/mindmaps/{id}/ops", (string id, HttpRequest request, IMindmapService maps, CancellationToken cancellationToken) =>
            ApplyOpsAsync(id, request.Body, maps, cancellationToken));

        endpoints.MapPost("/api/mindmaps/{id}/restore", (string id, HttpRequest request, IMindmapService maps, CancellationToken cancellationToken) =>
            RestoreAsync(id, request.Body, maps, cancellationToken));

        endpoints.MapPost("/api/mindmaps/{id}/arrange", (
                string id,
                HttpRequest request,
                IMindmapService maps,
                IMindmapLayoutService layout,
                CancellationToken cancellationToken) =>
            ArrangeAsync(id, request.Body, maps, layout, cancellationToken));
    }

    public static async Task<IResult> OutlineAsync(
        string id,
        string? grant,
        IMindmapService maps,
        ExportGrants grants,
        ISettingsService settings,
        ILoggerService logger,
        CancellationToken cancellationToken = default)
    {
        var loaded = await maps.GetAsync(id, cancellationToken).ConfigureAwait(false);
        if (!loaded.IsSuccess)
            return IsMissing(loaded.ErrorMessage, id)
                ? UnknownMap(id)
                : ServerError(loaded.ErrorMessage, $"Mindmap '{id}' could not be read.");
        if (loaded.Value is null)
            return UnknownMap(id);

        if (ExportDestination.Claim(grant, grants, out var target) is { } refusal)
            return refusal;

        var outline = Encoding.UTF8.GetBytes(MindmapMarkdownExporter.ExportOutline(loaded.Value, InlineMarkdownSerializer.SerializeSpans));
        if (target is null)
            return Results.File(outline, OutlineContentType, OutlineFileName(loaded.Value.Title));

        var pending = string.Empty;
        try
        {
            pending = ExportDestination.PathFor(target, ".md");
            await File.WriteAllBytesAsync(pending, outline, cancellationToken).ConfigureAwait(false);
            return await ExportDestination.CommitAsync(target, pending, settings).ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            ExportDestination.Discard(pending);
            throw;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return ExportDestination.Failed(target, pending, logger, LogCategory, ex);
        }
    }

    public static async Task<IResult> ArrangeAsync(
        string id,
        Stream requestBody,
        IMindmapService maps,
        IMindmapLayoutService layout,
        CancellationToken cancellationToken = default)
    {
        var (ok, body, error) = await MindmapJson.ReadAsync<ArrangeMindmapDto>(requestBody, cancellationToken).ConfigureAwait(false);
        if (!ok)
            return error!;

        var before = (await maps.GetAsync(id, cancellationToken).ConfigureAwait(false)).Value;
        if (before is null)
            return UnknownMap(id);

        if (before.Revision != body!.ExpectedRevision)
            return MindmapJson.Json(
                new MindmapEditErrorDto(
                    "rev_conflict",
                    $"Revision {body.ExpectedRevision} is stale; the map is at {before.Revision}.",
                    before.Revision, null, null, null),
                StatusCodes.Status409Conflict);

        var sizes = ReadSizes(body.Sizes);
        var moves = await MindmapArrange
            .ComputeAsync(before, sizes, Blank(body.Algorithm), layout, cancellationToken)
            .ConfigureAwait(false);

        if (body.DryRun)
            return MindmapJson.Ok(new ArrangeCountDto(before.Revision, moves.Count(move => move is MoveOp)));

        // No deltas are sent so the client's document and undo stack stay untouched.
        if (moves.Count == 0)
            return MindmapJson.Ok(new MindmapOpsResultDto(
                before.Revision, before.Revision, EmptyIds, 0, null, null, OrderOf(before)));

        return await CommitAsync(id, body.ExpectedRevision, moves, maps, cancellationToken).ConfigureAwait(false);
    }

    private static IReadOnlyDictionary<string, MindmapArrangeSize> ReadSizes(
        IReadOnlyDictionary<string, double[]>? sizes)
    {
        var read = new Dictionary<string, MindmapArrangeSize>(StringComparer.Ordinal);
        if (sizes is null)
            return read;

        foreach (var (elementId, pair) in sizes)
        {
            // A malformed size is dropped rather than failing the whole arrange over one bad number.
            if (pair is { Length: >= 2 } && double.IsFinite(pair[0]) && double.IsFinite(pair[1]))
                read[elementId] = new MindmapArrangeSize(pair[0], pair[1]);
        }

        return read;
    }

    // Order is sent with the deltas so the client stays in step without refetching.
    public static async Task<IResult> ApplyOpsAsync(
        string id,
        Stream requestBody,
        IMindmapService maps,
        CancellationToken cancellationToken = default)
    {
        var (ok, body, error) = await MindmapJson.ReadAsync<ApplyMindmapOpsDto>(requestBody, cancellationToken).ConfigureAwait(false);
        if (!ok)
            return error!;

        if (!MindmapOpParser.TryParse(body!.Ops, out var ops, out var parseError, out var failedOpIndex))
            return MindmapJson.Json(
                new MindmapEditErrorDto("validation_error", parseError, body.ExpectedRevision,
                    failedOpIndex >= 0 ? failedOpIndex : null, null, null),
                StatusCodes.Status400BadRequest);

        return await CommitAsync(id, body.ExpectedRevision, ops, maps, cancellationToken).ConfigureAwait(false);
    }

    // Deltas are read inside the per-map write gate so no other commit falls between them.
    private static async Task<IResult> CommitAsync(
        string id,
        long expectedRevision,
        IReadOnlyList<MindmapEditOp> ops,
        IMindmapService maps,
        CancellationToken cancellationToken)
    {
        var applied = await maps.ApplyAsync(id, expectedRevision, ops, cancellationToken).ConfigureAwait(false);
        if (!applied.IsSuccess || applied.Value is null)
            return ServerError(applied.ErrorMessage, $"The edit batch for mindmap '{id}' could not be applied.");

        var result = applied.Value;
        return result.Success ? MindmapJson.Ok(Committed(result)) : Rejected(result);
    }

    public static async Task<IResult> RestoreAsync(
        string id,
        Stream requestBody,
        IMindmapService maps,
        CancellationToken cancellationToken = default)
    {
        var (ok, body, error) = await MindmapJson.ReadAsync<RestoreMindmapDto>(requestBody, cancellationToken).ConfigureAwait(false);
        if (!ok)
            return error!;

        var restored = await maps.RestoreAsync(id, body!.ExpectedRevision, body.Delta, cancellationToken).ConfigureAwait(false);
        if (!restored.IsSuccess || restored.Value is null)
            return ServerError(restored.ErrorMessage, $"The restore for mindmap '{id}' could not be applied.");

        // A delta rewrites ids verbatim so replaying it over a newer edit would silently revert that edit.
        var result = restored.Value;
        if (!result.Success)
            return Rejected(result);

        return MindmapJson.Ok(new MindmapRestoreResultDto(result.Revision, result.BaseRevision, OrderDto(result.Order)));
    }

    private static MindmapOpsResultDto Committed(MindmapEditResult result) => new(
        result.Revision,
        result.BaseRevision,
        result.CreatedIds,
        result.DeletedCount,
        result.Undo,
        result.Redo,
        OrderDto(result.Order));

    private static MindmapDocumentOrderDto? OrderDto(MindmapDocumentOrder? order) =>
        order is null ? null : new MindmapDocumentOrderDto(order.Elements, order.Edges);

    private static MindmapDocumentOrderDto OrderOf(MindmapDocument document) =>
        new(document.Elements.Select(e => e.Id).ToList(), document.Edges.Select(e => e.Id).ToList());

    // 409 means the map moved on so the client rebases on the returned revision.
    private static IResult Rejected(MindmapEditResult result)
    {
        var err = result.Error!;
        var (code, status) = err.Code switch
        {
            MindmapEditErrorCode.RevConflict => ("rev_conflict", StatusCodes.Status409Conflict),
            MindmapEditErrorCode.NotFound => ("not_found", StatusCodes.Status404NotFound),
            MindmapEditErrorCode.WouldCycle => ("would_cycle", StatusCodes.Status400BadRequest),
            MindmapEditErrorCode.BadContentType => ("bad_content_type", StatusCodes.Status400BadRequest),
            _ => ("validation_error", StatusCodes.Status400BadRequest),
        };

        return MindmapJson.Json(
            new MindmapEditErrorDto(code, err.Message, result.Revision, err.FailedOpIndex, err.ContendedIds, err.Suggestions),
            status);
    }

    private static IResult UnknownMap(string id) =>
        Results.NotFound(new ErrorDto("unknown_mindmap", $"No mindmap '{id}'."));

    private static IResult ServerError(string? detail, string fallback) =>
        Results.Json(new ErrorDto("mindmap_error", detail ?? fallback), statusCode: StatusCodes.Status500InternalServerError);

    // The service reports a missing map only as a message so this check reads the text.
    private static bool IsMissing(string? errorMessage, string id) =>
        errorMessage is not null
        && errorMessage.Contains(id, StringComparison.Ordinal)
        && errorMessage.Contains("not found", StringComparison.OrdinalIgnoreCase);

    // A title of only invalid characters leaves nothing so a fallback is needed.
    internal static string OutlineFileName(string? title)
    {
        var name = Blank(title) ?? "mindmap";

        name = PortableFileName.ReplaceInvalidCharacters(name);

        // A space that a trailing dot hid is removed by the second trim.
        name = name.Trim().Trim('.').Trim();
        return (string.IsNullOrWhiteSpace(name) || ReservedFileNames.IsReserved(name) ? "mindmap" : name) + ".md";
    }
}
