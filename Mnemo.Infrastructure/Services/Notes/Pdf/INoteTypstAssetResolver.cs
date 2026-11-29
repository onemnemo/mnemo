namespace Mnemo.Infrastructure.Services.Notes.Pdf;

/// <summary>Typst rejects drive-letter paths. Assets are copied into the export workdir.</summary>
public interface INoteTypstAssetResolver
{
    /// <summary>Null when the asset cannot be resolved. The composer then falls back to alt text.</summary>
    string? ResolveImagePath(string reference);
}
