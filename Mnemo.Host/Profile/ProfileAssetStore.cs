using Mnemo.Host.Assets;
using Mnemo.Infrastructure.Common;

namespace Mnemo.Host.Profile;

// No sweeper runs here since the avatar's settings key is not read by the sweep reference sources.
public static class ProfileAssetStore
{
    private static string ResolveDirectory() =>
        MnemoAppPaths.GetAvatarDirectory();

    private static readonly ManagedAssetStore Store = new(ResolveDirectory, ManagedAssetStore.ImageExtensions);

    public static bool IsAllowedExtension(string? extension) => Store.IsAllowedExtension(extension);

    public static string GenerateAssetId(string? extension) => Store.GenerateAssetId(extension);

    public static string? ResolvePath(string? assetId) => Store.ResolvePath(assetId);

    public static Task<string> SaveAsync(Stream content, string assetId, CancellationToken cancellationToken) =>
        Store.SaveAsync(content, assetId, cancellationToken);

    // Called only after a successful save so a failed upload leaves the current picture in place.
    public static void PruneAllExcept(string assetId)
    {
        var directory = ResolveDirectory();
        if (!Directory.Exists(directory))
            return;

        foreach (var path in Directory.EnumerateFiles(directory))
        {
            if (string.Equals(Path.GetFileName(path), assetId, StringComparison.OrdinalIgnoreCase))
                continue;

            try
            {
                File.Delete(path);
            }
            catch (IOException)
            {
                // A locked file is retried on the next upload rather than failing this one.
            }
            catch (UnauthorizedAccessException)
            {
            }
        }
    }
}
