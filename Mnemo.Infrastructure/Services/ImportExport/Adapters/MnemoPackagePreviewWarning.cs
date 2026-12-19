using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Services.ImportExport.Adapters;

/// <summary>Keeps the wording identical across the three .mnemo adapters.</summary>
internal static class MnemoPackagePreviewWarning
{
    public static TransferWarning PreviewFailed(string? errorMessage, Exception? exception) =>
        (errorMessage, exception) switch
        {
            (_, { } cause) => TransferWarning.Failed("PackagePreviewFailed", cause),
            ({ } message, _) => TransferWarning.Failed("PackagePreviewFailed", message),
            _ => TransferWarning.Of("PackagePreviewUnavailable")
        };
}
