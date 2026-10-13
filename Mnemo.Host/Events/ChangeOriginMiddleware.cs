using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Mnemo.Core.Services;

namespace Mnemo.Host.Events;

/// <summary>Reads the window's origin id off a request, so every write it causes carries it.</summary>
public static class ChangeOriginMiddleware
{
    /// <summary>Header the SPA sends on its API calls. A request without it has no origin.</summary>
    public const string HeaderName = "X-Mnemo-Origin";

    private const int MaxLength = 64;

    public static IApplicationBuilder UseChangeOrigin(this IApplicationBuilder app) =>
        app.Use(async (ctx, next) =>
        {
            var origin = Read(ctx.Request);
            if (origin is null)
            {
                await next(ctx).ConfigureAwait(false);
                return;
            }

            var accessor = ctx.RequestServices.GetRequiredService<IChangeOriginAccessor>();
            using (accessor.Use(origin))
                await next(ctx).ConfigureAwait(false);
        });

    /// <summary>The header value when it is a plain id, otherwise null. An odd value is dropped, not trusted.</summary>
    internal static string? Read(HttpRequest request)
    {
        var value = request.Headers[HeaderName].ToString();
        if (value.Length is 0 or > MaxLength)
            return null;

        foreach (var c in value)
        {
            if (!(char.IsAsciiLetterOrDigit(c) || c == '-'))
                return null;
        }

        return value;
    }
}
