using System.Collections.Generic;
using Mnemo.Core.Models;

namespace Mnemo.Host.Contracts;

/// <summary>Id is the lowercase form the SPA sends back while the database keeps the capitalized name.</summary>
public sealed record ThemeDto(
    string Id,
    string Name,
    string DisplayName,
    string Description,
    IReadOnlyList<string> PreviewColors)
{
    public static ThemeDto FromManifest(ThemeManifest manifest) => new(
        manifest.Name.ToLowerInvariant(),
        manifest.Name,
        string.IsNullOrWhiteSpace(manifest.DisplayName) ? manifest.Name : manifest.DisplayName,
        manifest.Description,
        manifest.PreviewColors);
}
