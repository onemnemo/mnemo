using System.Collections.Generic;
using System.IO;
using Mnemo.Core.Models.Mindmap;
using Mnemo.Infrastructure.Common;

namespace Mnemo.Infrastructure.Services.Mindmap;

/// <summary>A content kind that has a file belongs in <see cref="Collect"/> and nowhere else.</summary>
public static class MindmapAssetReferences
{
    public const string AssetOwner = "mindmap-assets";

    public static void Collect(MindmapDocument document, ISet<string> into)
    {
        foreach (var element in document.Elements)
        {
            var assetId = element.Content switch
            {
                CanvasImageContent canvas => canvas.AssetId,
                ImageContent image => image.AssetId,
                _ => null,
            };

            if (Parse(assetId) is { } id)
                into.Add(id);
        }
    }

    public static string? Parse(string? assetId)
    {
        if (string.IsNullOrWhiteSpace(assetId))
            return null;

        // A rooted path is a desktop-era reference into the shared images directory that nothing
        // sweeps. One pointing into the mindmap directory should not exist. If it does reading it
        // as a reference errs toward keeping the file.
        if (Path.IsPathRooted(assetId))
            return MnemoAppPaths.IsPathUnderMindmapAssetsDirectory(assetId) ? Path.GetFileName(assetId) : null;

        // Anything else that is a single safe segment is a managed asset id. Urls and other schemes
        // fall out here as unreferenced by the store which is what they are.
        return assetId.Contains('/') || assetId.Contains('\\') || assetId.Contains(':') ? null : assetId;
    }
}
