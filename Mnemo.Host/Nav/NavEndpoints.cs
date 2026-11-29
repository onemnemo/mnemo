using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Host.HeadlessShell;

namespace Mnemo.Host.Nav;

public static class NavEndpoints
{
    public static void MapNav(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/nav", (HeadlessSidebarService sidebar) =>
        {
            return sidebar.BuildNavModel()
                .Select(category => new NavCategoryDto(
                    category.Key,
                    category.Ns,
                    category.Order,
                    category.Footer,
                    category.Items
                        .Select(item => new NavItemDto(
                            item.Route,
                            item.LabelKey,
                            item.Ns,
                            NormalizeIcon(item.Icon),
                            item.Order,
                            item.ChildRoutes))
                        .ToList()))
                .ToList();
        });
    }

    private static string NormalizeIcon(string icon)
    {
        const string marker = "/Icons/";
        var index = icon.IndexOf(marker, StringComparison.OrdinalIgnoreCase);
        var tail = index >= 0 ? icon[(index + marker.Length)..] : icon;
        if (tail.EndsWith(".svg", StringComparison.OrdinalIgnoreCase))
            tail = tail[..^4];
        return tail.ToLowerInvariant();
    }
}
