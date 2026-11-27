using Microsoft.AspNetCore.Http;
using Microsoft.Net.Http.Headers;

namespace Mnemo.Host.Assets;

public static class ImageFileResults
{
    /// <summary>Serves a file named by its content hash. The name pins the bytes.</summary>
    public static IResult Immutable(HttpResponse response, string path)
    {
        response.Headers.CacheControl = "private, max-age=31536000, immutable";
        Harden(response, path);
        return Results.File(Path.GetFullPath(path), ManagedAssetStore.ContentTypeForExtension(Path.GetExtension(path)));
    }

    /// <summary>Serves a file whose bytes can change. An unchanged file answers 304.</summary>
    public static IResult Revalidated(HttpResponse response, string path)
    {
        var file = new FileInfo(path);
        var modified = file.LastWriteTimeUtc;
        response.Headers.CacheControl = "private, no-cache";
        Harden(response, path);
        return Results.File(
            file.FullName,
            ManagedAssetStore.ContentTypeForExtension(file.Extension),
            lastModified: modified,
            entityTag: new EntityTagHeaderValue($"\"{file.Length:x}-{modified.Ticks:x}\""));
    }

    /// <summary>
    /// An SVG that is opened as a page rather than drawn by an image element must not be able to run
    /// script or load anything, so it is served with no sources allowed beyond its own inline style.
    /// </summary>
    private static void Harden(HttpResponse response, string path)
    {
        if (!string.Equals(Path.GetExtension(path), ".svg", StringComparison.OrdinalIgnoreCase))
            return;
        response.Headers.ContentSecurityPolicy = "default-src 'none'; style-src 'unsafe-inline'; img-src data:";
        response.Headers.XContentTypeOptions = "nosniff";
    }
}
