using Microsoft.AspNetCore.Builder;

namespace Mnemo.Host.Web;

/// <summary>Only image routes may accept the ImageCookie on GET.</summary>
public sealed class ImageCookieRoute
{
    private ImageCookieRoute()
    {
    }

    internal static ImageCookieRoute Instance { get; } = new();
}

public static class ImageCookieRouteExtensions
{
    public static RouteHandlerBuilder AllowImageCookie(this RouteHandlerBuilder builder)
        => builder.WithMetadata(ImageCookieRoute.Instance);
}
