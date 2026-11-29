using System.Security.Cryptography;

using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.FileProviders;
using Mnemo.Host.Contracts;

namespace Mnemo.Host.Web;

/// <summary>index.html is templated once at startup because PhotinoX has no init script injection.</summary>
public static class SpaHosting
{
    public static SpaDocument LoadTemplatedIndex(string spaRoot, string bearerToken)
    {
        var indexPath = Path.Combine(spaRoot, "index.html");
        if (!File.Exists(indexPath))
        {
            throw new InvalidOperationException(
                $"SPA index.html not found at '{indexPath}'. Build mnemo-web (npm run build) or point MNEMO_SPA_ROOT at its dist folder.");
        }

        var html = File.ReadAllText(indexPath);

        // Only bare script tags need the nonce because scripts with a src are covered by 'self'.
        var nonce = CreateNonce();
        html = html.Replace("<script>", $"<script nonce=\"{nonce}\">", StringComparison.Ordinal);

        const string marker = "</head>";
        var insertAt = html.IndexOf(marker, StringComparison.OrdinalIgnoreCase);
        if (insertAt < 0)
        {
            throw new InvalidOperationException($"'{indexPath}' has no </head> tag to template the auth token into.");
        }

        // WebKit disables content-visibility to avoid unpainted note blocks.
        var engine = ResolveEngine();
        var templated = html.Insert(
            insertAt,
            $"<script nonce=\"{nonce}\">window.__MNEMO_TOKEN__ = \"{bearerToken}\"; " +
            $"window.__MNEMO_ENGINE__ = \"{engine}\";</script>");

        return new SpaDocument(templated, BuildPolicy(nonce));
    }

    internal static string ResolveEngine() => OperatingSystem.IsWindows() ? "chromium" : "webkit";

    /// <summary>Per launch rather than per response because the page is templated once at startup.</summary>
    private static string CreateNonce() => Convert.ToBase64String(RandomNumberGenerator.GetBytes(16));

    /// <summary>Styles keep unsafe-inline because components add stylesheets at runtime. worker-src stays self so the PDF worker is bundled rather than blob-wrapped.</summary>
    private static string BuildPolicy(string nonce) => string.Join("; ",
        "default-src 'self'",
        $"script-src 'self' 'nonce-{nonce}'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        "media-src 'self' blob:",
        "worker-src 'self'",
        "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'none'",
        "frame-ancestors 'none'");

    public static void MapSpa(WebApplication app, string spaRoot, SpaDocument document, ImageCookie imageCookie)
    {
        // Intercepts index.html requests so the untemplated file is never served.
        app.Use(async (ctx, next) =>
        {
            if (HttpMethods.IsGet(ctx.Request.Method)
                && (ctx.Request.Path == "/" || ctx.Request.Path == "/index.html"))
            {
                await WriteIndexAsync(ctx, document, imageCookie).ConfigureAwait(false);
                return;
            }

            await next(ctx).ConfigureAwait(false);
        });

        app.UseStaticFiles(new StaticFileOptions
        {
            FileProvider = new PhysicalFileProvider(spaRoot),
            OnPrepareResponse = ctx =>
            {
                if (CacheControlFor(ctx.Context.Request.Path) is { } cacheControl)
                    ctx.Context.Response.Headers.CacheControl = cacheControl;
            },
        });

        app.MapFallback(async ctx =>
        {
            if (ctx.Request.Path.StartsWithSegments("/api"))
            {
                ctx.Response.StatusCode = StatusCodes.Status404NotFound;
                await ctx.Response.WriteAsJsonAsync(new ErrorDto("not_found", "Unknown API route.")).ConfigureAwait(false);
                return;
            }

            await WriteIndexAsync(ctx, document, imageCookie).ConfigureAwait(false);
        });
    }

    /// <summary>Assets carry a content hash so they can be immutable. Fonts keep their names so they get only a day.</summary>
    internal static string? CacheControlFor(PathString path)
    {
        if (path.StartsWithSegments("/assets"))
            return "public, max-age=31536000, immutable";
        if (path.StartsWithSegments("/fonts"))
            return "public, max-age=86400";
        return null;
    }

    private static Task WriteIndexAsync(HttpContext ctx, SpaDocument document, ImageCookie imageCookie)
    {
        ctx.Response.ContentType = "text/html; charset=utf-8";
        // The token changes every launch. A cached page would hold a dead one.
        ctx.Response.Headers.CacheControl = "no-store";
        // Set on the document only because a policy applies to the page it is read under.
        ctx.Response.Headers.ContentSecurityPolicy = document.ContentSecurityPolicy;
        imageCookie.AppendTo(ctx.Response);
        return ctx.Response.WriteAsync(document.Html);
    }
}
