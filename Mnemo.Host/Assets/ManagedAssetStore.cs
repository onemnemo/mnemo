using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services;

namespace Mnemo.Host.Assets;

/// <summary>Asset ids are bare names. They can never resolve outside the directory.</summary>
public sealed class ManagedAssetStore
{
    public const long MaxFileBytes = 20L * 1024 * 1024;

    public static readonly IReadOnlySet<string> ImageExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp",
    };

    private static readonly Dictionary<string, string> ContentTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        [".png"] = "image/png",
        [".jpg"] = "image/jpeg",
        [".jpeg"] = "image/jpeg",
        [".gif"] = "image/gif",
        [".webp"] = "image/webp",
        [".bmp"] = "image/bmp",
        [".svg"] = "image/svg+xml",
    };

    private readonly Func<string> _directory;
    private readonly IReadOnlySet<string>? _requiredExtensions;

    /// <param name="directory">Resolved on each call and never captured.</param>
    public ManagedAssetStore(Func<string> directory, IReadOnlySet<string>? requiredExtensions = null)
    {
        _directory = directory;
        _requiredExtensions = requiredExtensions;
    }

    public string Directory => _directory();

    public bool IsAllowedExtension(string? extension) =>
        _requiredExtensions is null || (!string.IsNullOrEmpty(extension) && _requiredExtensions.Contains(extension));

    public static string ContentTypeForExtension(string? extension) =>
        extension is not null && ContentTypes.TryGetValue(extension, out var type) ? type : "application/octet-stream";

    public bool IsValidAssetId(string? assetId)
    {
        if (string.IsNullOrWhiteSpace(assetId))
            return false;
        if (assetId.Contains('/') || assetId.Contains('\\') || assetId.Contains(".."))
            return false;
        if (!string.Equals(assetId, Path.GetFileName(assetId), StringComparison.Ordinal))
            return false;
        if (assetId.EndsWith(SharedImageStore.PendingSuffix, StringComparison.OrdinalIgnoreCase))
            return false;
        return IsAllowedExtension(Path.GetExtension(assetId));
    }

    public static string SanitizeExtension(string? fileName)
    {
        var ext = Path.GetExtension(fileName) ?? string.Empty;
        if (ext.Length > 8 || ext.Any(c => !char.IsLetterOrDigit(c) && c != '.'))
            ext = string.Empty;
        return ext.ToLowerInvariant();
    }

    public string GenerateAssetId(string? extension)
    {
        var normalized = (extension ?? string.Empty).ToLowerInvariant();
        if (!IsAllowedExtension(normalized) && _requiredExtensions is not null)
            throw new ArgumentException($"Extension '{extension}' is not accepted by this store.", nameof(extension));
        return Guid.NewGuid().ToString("N") + normalized;
    }

    public string? ResolvePath(string? assetId) =>
        IsValidAssetId(assetId) ? Path.Combine(Directory, assetId!) : null;

    public string? AssetIdForPath(string? path)
    {
        if (string.IsNullOrWhiteSpace(path) || !MnemoAppPaths.IsPathUnder(path, Directory))
            return null;
        var name = Path.GetFileName(path);
        return IsValidAssetId(name) ? name : null;
    }

    /// <summary>Old attachment references carry no file extension.</summary>
    public string? FindByBareId(string? bareId) => FindByBareId(Directory, bareId, this);

    public static string? FindByBareId(string directory, string? bareId, ManagedAssetStore idPolicy)
    {
        if (string.IsNullOrWhiteSpace(bareId))
            return null;
        // The id feeds a file glob. A wildcard such as * would match files the caller never named.
        foreach (var c in bareId)
        {
            if (!char.IsAsciiLetterOrDigit(c) && c != '-')
                return null;
        }
        if (!System.IO.Directory.Exists(directory))
            return null;

        foreach (var candidate in System.IO.Directory.EnumerateFiles(directory, bareId + ".*"))
        {
            if (idPolicy.IsValidAssetId(Path.GetFileName(candidate)))
                return candidate;
        }
        return null;
    }

    public async Task<string> SaveAsync(Stream content, string assetId, CancellationToken cancellationToken = default)
    {
        var finalPath = ResolvePath(assetId)
            ?? throw new ArgumentException($"Malformed asset id '{assetId}'.", nameof(assetId));

        System.IO.Directory.CreateDirectory(Directory);
        var tempPath = finalPath + SharedImageStore.PendingSuffix;
        try
        {
            await using (var file = File.Create(tempPath))
                await content.CopyToAsync(file, cancellationToken).ConfigureAwait(false);

            var extension = Path.GetExtension(assetId);
            if (ImageExtensions.Contains(extension) && !await IsImageSignatureValidAsync(tempPath, extension, cancellationToken).ConfigureAwait(false))
                throw new InvalidDataException($"The upload does not contain {extension} image data.");

            File.Move(tempPath, finalPath, overwrite: true);
            return finalPath;
        }
        catch
        {
            TryDelete(tempPath);
            throw;
        }
    }

    private static async Task<bool> IsImageSignatureValidAsync(string path, string extension, CancellationToken cancellationToken)
    {
        var header = new byte[ImageContentType.HeaderBytes];
        int read;
        await using (var file = File.OpenRead(path))
            read = await file.ReadAtLeastAsync(header, header.Length, throwOnEndOfStream: false, cancellationToken).ConfigureAwait(false);
        return MatchesImageSignature(header.AsSpan(0, read), extension);
    }

    /// <summary>A renamed executable or HTML file must not become a servable image.</summary>
    public static bool MatchesImageSignature(ReadOnlySpan<byte> header, string? extension) =>
        ImageContentType.Matches(header, extension);

    private static void TryDelete(string path)
    {
        try
        {
            File.Delete(path);
        }
        catch (IOException)
        {
            // A locked temp file is left for the sweeper to collect.
        }
        catch (UnauthorizedAccessException)
        {
        }
    }
}
