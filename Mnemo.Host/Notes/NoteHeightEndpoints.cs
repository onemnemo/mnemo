using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;

namespace Mnemo.Host.Notes;

/// <summary>Measured block heights for the open note. The editor writes them after layout and reads them back on the next open.</summary>
public static class NoteHeightEndpoints
{
    private const int MaxWidthPx = 20_000;
    private const int MaxBatch = 20_000;
    private const double MaxHeight = 1_000_000;

    public static void MapNoteHeights(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/notes/{id}/heights", async (
            string id,
            int profile,
            int width,
            INoteBlockHeightStore heights,
            CancellationToken cancellationToken) =>
        {
            if (!ValidKey(profile, width))
                return Results.BadRequest(new ErrorDto("invalid_request", "A profile and a width are required."));

            var rows = await heights.ReadBlockHeightsAsync(id, profile, width, cancellationToken).ConfigureAwait(false);
            if (rows is null)
                return Results.NotFound(new ErrorDto("unknown_note", $"No note '{id}'."));

            return Results.Ok(new NoteBlockHeightsDto(
                [.. rows.Select(r => r.Sid)],
                [.. rows.Select(r => r.Hash)],
                [.. rows.Select(r => r.Height)]));
        }).RequireNotesMigrated();

        endpoints.MapPut("/api/notes/{id}/heights", async (
            string id,
            PutNoteBlockHeightsDto body,
            INoteBlockHeightStore heights,
            CancellationToken cancellationToken) =>
        {
            if (!ValidKey(body.Profile, body.Width))
                return Results.BadRequest(new ErrorDto("invalid_request", "A profile and a width are required."));

            var sids = body.Sids ?? [];
            var hashes = body.Hashes ?? [];
            var measured = body.Heights ?? [];
            if (sids.Count != hashes.Count || sids.Count != measured.Count || sids.Count > MaxBatch)
                return Results.BadRequest(new ErrorDto("invalid_request", "A batch needs matching arrays of at most 20000 blocks."));

            var rows = new List<BlockHeightRow>(sids.Count);
            for (var i = 0; i < sids.Count; i++)
            {
                if (string.IsNullOrEmpty(sids[i]) || !double.IsFinite(measured[i]) || measured[i] <= 0 || measured[i] > MaxHeight)
                    return Results.BadRequest(new ErrorDto("invalid_request", "A height must be a positive number and a block needs a sid."));
                rows.Add(new BlockHeightRow(sids[i], hashes[i], measured[i]));
            }

            var written = await heights
                .WriteBlockHeightsAsync(id, body.Profile, body.Width, rows, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), cancellationToken)
                .ConfigureAwait(false);
            return written
                ? Results.NoContent()
                : Results.NotFound(new ErrorDto("unknown_note", $"No note '{id}'."));
        }).RequireNotesMigrated();
    }

    private static bool ValidKey(int profile, int width) =>
        profile >= 0 && width is > 0 and <= MaxWidthPx;
}
