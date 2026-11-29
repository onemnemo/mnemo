namespace Mnemo.Host.Contracts;

/// <param name="Title">Supplied by the caller because the SPA holds the translations.</param>
public sealed record ExportSaveTargetRequest(string? Title, string? FileName);

/// <param name="Available">False when no window can raise a chooser. The caller then falls back to a browser download.</param>
/// <param name="ConfirmOverwrite">The extension was appended. The result already exists, so the caller must ask before overwriting.</param>
public sealed record ExportSaveTargetDto(bool Available, string? Path, string? Grant = null, bool ConfirmOverwrite = false);

public sealed record ExportSavedDto(string Path);

/// <param name="Available">False when there is no window. The dialog hides the destination row.</param>
/// <param name="Folders">Where exports have gone. The most recent comes first and the list is never empty.</param>
public sealed record ExportFoldersDto(bool Available, IReadOnlyList<string> Folders);

public static class TransferLimits
{
    /// <summary>Far above the image cap because one package holds a whole collection of media.</summary>
    public const long MaxFileBytes = 512L * 1024 * 1024;

    /// <summary>Slightly above the file cap so multipart framing cannot fail a legal file.</summary>
    public const long MaxRequestBytes = MaxFileBytes + (4L * 1024 * 1024);

    public const long MaxFileMegabytes = MaxFileBytes / (1024 * 1024);
}
