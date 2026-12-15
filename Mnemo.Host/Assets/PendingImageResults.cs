using Microsoft.AspNetCore.Http;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services;

namespace Mnemo.Host.Assets;

public static class PendingImageResults
{
    private const string Svg =
        "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"64\" height=\"64\" viewBox=\"0 0 64 64\">"
        + "<rect width=\"64\" height=\"64\" rx=\"6\" fill=\"#808080\" fill-opacity=\"0.16\"/></svg>";

    /// <summary>
    /// A placeholder for an image that sync has not downloaded yet. Null when the image is not pending. It is never
    /// cached so the next load shows the real image.
    /// </summary>
    public static IResult? Placeholder(HttpResponse response, string assetId, ISyncPendingAssets? pending)
    {
        if (pending is null || !SharedImageStore.IsContentName(assetId) || !pending.IsPending(assetId))
            return null;
        response.Headers.CacheControl = "no-store";
        return Results.Text(Svg, "image/svg+xml");
    }
}
