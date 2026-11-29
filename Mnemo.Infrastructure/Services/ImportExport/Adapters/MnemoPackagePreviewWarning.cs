using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Services.ImportExport.Adapters;

/// <summary>Keeps the wording identical across the three .mnemo adapters.</summary>
internal static class MnemoPackagePreviewWarning
{
    public static TransferWarning PreviewFailed(string? errorMessage) =>
        errorMessage is { } message
            ? TransferWarning.Failed("PackagePreviewFailed", message)
            : TransferWarning.Of("PackagePreviewUnavailable");
}
