using Mnemo.Core.Services;
using Mnemo.Host.Assets;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services;

namespace Mnemo.Host.Notes;

// Uses the same rules as the asset endpoint so an export embeds what the editor shows.
public sealed class NoteAssetImageLocator : INotePdfImageLocator
{
    private const string AttachmentPrefix = "attachment:";

    private readonly SharedImageStore _shared;
    private readonly ManagedAssetStore _noteAssetsStore;
    private readonly string _noteAssetsDirectory;
    private readonly string _imagesDirectory;

    public NoteAssetImageLocator(NoteAssets assets, SharedImageStore images)
        : this(images, assets.Store, MnemoAppPaths.GetNoteAssetsDirectory(), MnemoAppPaths.GetImagesDirectory())
    {
    }

    public NoteAssetImageLocator(SharedImageStore shared, ManagedAssetStore noteAssetsStore, string noteAssetsDirectory, string imagesDirectory)
    {
        _shared = shared;
        _noteAssetsStore = noteAssetsStore;
        _noteAssetsDirectory = noteAssetsDirectory;
        _imagesDirectory = imagesDirectory;
    }

    public string? LocateImageFilePath(string reference)
    {
        if (string.IsNullOrWhiteSpace(reference))
            return null;

        if (reference.StartsWith(AttachmentPrefix, StringComparison.OrdinalIgnoreCase))
        {
            var rest = reference[AttachmentPrefix.Length..];
            var end = rest.IndexOf(':');
            var guid = end >= 0 ? rest[..end] : rest;
            return ResolveByBareId(guid);
        }

        if (MnemoAppPaths.IsStoredAbsolutePath(reference))
        {
            // Desktop-era absolute paths are served only from the folders notes may reference.
            return MnemoAppPaths.ResolveStoredImagePath(reference, _imagesDirectory, _noteAssetsDirectory);
        }

        // Exact match first then bare guid for ids that arrive without an extension.
        if (_shared.Locate(reference) is { } shared)
            return shared;
        var exact = _noteAssetsStore.ResolvePath(reference);
        if (exact is not null && File.Exists(exact))
            return exact;

        return ResolveByBareId(reference);
    }

    private string? ResolveByBareId(string? bareId)
    {
        if (string.IsNullOrWhiteSpace(bareId))
            return null;

        var owned = _noteAssetsStore.FindByBareId(bareId);
        if (owned is not null && File.Exists(owned))
            return owned;

        var legacy = ManagedAssetStore.FindByBareId(_imagesDirectory, bareId, _noteAssetsStore);
        return legacy is not null && File.Exists(legacy) ? legacy : null;
    }
}
