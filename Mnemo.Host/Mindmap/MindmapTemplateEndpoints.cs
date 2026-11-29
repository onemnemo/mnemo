using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Models.Mindmap;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;

namespace Mnemo.Host.Mindmap;

// The cascade runs client side against served templates so no copy can drift.
public static class MindmapTemplateEndpoints
{
    public static void MapMindmapTemplates(this IEndpointRouteBuilder endpoints)
    {
        // Refreshed per call because a template saved in another window would stay invisible until restart.
        endpoints.MapGet("/api/mindmaps/templates", async (
            IMindmapStyleTemplateProvider templates,
            CancellationToken cancellationToken) =>
        {
            await templates.RefreshAsync(cancellationToken).ConfigureAwait(false);
            // Clients read the default id rather than hard-coding it.
            return MindmapJson.Ok(new MindmapTemplatesDto(
                templates.Default.Id,
                templates.All,
                templates.BuiltIns.Select(template => template.Id).ToList()));
        });

        // Shares the capture walk so the picker never offers a level the capture would skip.
        endpoints.MapGet("/api/mindmaps/{mapId}/style-capture/{rootId}", async (
            string mapId,
            string rootId,
            IMindmapService maps,
            CancellationToken cancellationToken) =>
        {
            var document = (await maps.GetAsync(mapId, cancellationToken).ConfigureAwait(false)).Value;
            if (document is null)
                return UnknownMap(mapId);

            return MindmapJson.Ok(new MindmapCaptureInfoDto(MindmapTemplateCapture.AvailableLevels(document, rootId)));
        });

        // Capture runs here so no second implementation can disagree about a saved template.
        endpoints.MapPost("/api/mindmaps/{mapId}/style-capture", async (
            string mapId,
            HttpRequest request,
            IMindmapService maps,
            IMindmapStyleTemplateProvider templates,
            CancellationToken cancellationToken) =>
        {
            var (ok, body, error) = await MindmapJson
                .ReadAsync<MindmapCaptureTemplateDto>(request.Body, cancellationToken)
                .ConfigureAwait(false);
            if (!ok)
                return error!;

            var name = body!.Name?.Trim();
            if (string.IsNullOrEmpty(name))
                return Results.BadRequest(new ErrorDto("invalid_name", "A template name is required."));
            if (string.IsNullOrWhiteSpace(body.RootId))
                return Results.BadRequest(new ErrorDto("invalid_root", "A node to capture from is required."));

            var document = (await maps.GetAsync(mapId, cancellationToken).ConfigureAwait(false)).Value;
            if (document is null)
                return UnknownMap(mapId);

            // A template with no rules would sit in the picker doing nothing.
            if (MindmapTemplateCapture.AvailableLevels(document, body.RootId) <= 0)
                return Results.BadRequest(new ErrorDto("nothing_to_capture", "That branch has no styles to save."));

            var template = MindmapTemplateCapture.Capture(
                document, body.RootId, $"user-{Guid.NewGuid():N}", name, body.Levels);

            await templates.SaveAsync(template, cancellationToken).ConfigureAwait(false);
            return MindmapJson.Ok(template);
        });

        endpoints.MapDelete("/api/mindmaps/templates/{id}", async (
            string id,
            IMindmapStyleTemplateProvider templates,
            CancellationToken cancellationToken) =>
        {
            // A built-in is not in the store so a delete would report success and change nothing.
            if (templates.BuiltIns.Any(template => string.Equals(template.Id, id, StringComparison.Ordinal)))
                return Results.BadRequest(new ErrorDto("built_in_template", "A built-in template cannot be deleted."));

            await templates.DeleteAsync(id, cancellationToken).ConfigureAwait(false);
            return Results.NoContent();
        });
    }

    private static IResult UnknownMap(string id) =>
        Results.NotFound(new ErrorDto("unknown_mindmap", $"No mindmap '{id}'."));
}
