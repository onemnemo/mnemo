using System.Security.Cryptography;
using System.Text.RegularExpressions;
using Mnemo.Sync;

namespace Mnemo.Infrastructure.Services.Sync.Assets;

/// <summary>Gives sync the images in the shared image store that are named by their content.</summary>
public sealed partial class ImageSyncAssetStore : ISyncAssetStore
{
    private readonly SharedImageStore _images;

    public ImageSyncAssetStore(SharedImageStore images)
    {
        _images = images;
    }

    public IReadOnlyList<string> FindReferences(string text)
    {
        var names = new List<string>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (Match match in ContentName().Matches(text))
        {
            if (seen.Add(match.Value))
                names.Add(match.Value);
        }
        return names;
    }

    public long MaxAssetBytes => ImageContentType.MaxImageBytes;

    public bool Exists(string name) => SharedImageStore.IsContentName(name) && _images.Locate(name) is not null;

    public async Task<byte[]?> ReadAsync(string name, CancellationToken cancellationToken)
    {
        if (!SharedImageStore.IsContentName(name) || _images.Locate(name) is not { } path)
            return null;
        try
        {
            var bytes = await File.ReadAllBytesAsync(path, cancellationToken).ConfigureAwait(false);
            return Holds(name, bytes) ? bytes : null;
        }
        catch (Exception ex) when (ex is FileNotFoundException or DirectoryNotFoundException)
        {
            return null;
        }
    }

    public async Task<bool> WriteVerifiedAsync(string name, byte[] bytes, CancellationToken cancellationToken)
    {
        // Checked here first so a hostile download is refused quietly instead of logged as a bad package.
        if (!SharedImageStore.IsContentName(name) || !Holds(name, bytes))
            return false;
        return await _images.RestoreAsync(name, bytes, cancellationToken).ConfigureAwait(false);
    }

    private static bool Holds(string name, byte[] bytes)
    {
        var header = bytes.AsSpan(0, Math.Min(bytes.Length, ImageContentType.HeaderBytes));
        return Convert.ToHexStringLower(SHA256.HashData(bytes)) + ImageContentType.DetectExtension(header) == name;
    }

    [GeneratedRegex(@"(?<![0-9A-Za-z])[0-9a-f]{64}\.(?:png|jpg|gif|webp|bmp)(?![0-9A-Za-z])")]
    private static partial Regex ContentName();
}
