using Microsoft.AspNetCore.Http;

namespace Mnemo.Host.Web;

/// <summary>Plain <c>img src</c> requests cannot send a bearer header. This cookie carries the token instead.</summary>
public sealed record ImageCookie(string Name, string Value)
{
    // The name includes the port because cookies ignore ports.
    public static ImageCookie Mint(int port) => new($"mnemo_img_{port}", LocalApiSecurity.MintBearerToken());

    public void AppendTo(HttpResponse response) => response.Cookies.Append(Name, Value, new CookieOptions
    {
        Path = "/api",
        HttpOnly = true,
        SameSite = SameSiteMode.Strict,
    });
}
