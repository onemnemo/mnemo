using System.IO;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Notes.Pdf;

/// <summary>Treats a reference as a filesystem path because notes store absolute paths.</summary>
public sealed class DirectPathImageLocator : INotePdfImageLocator
{
    public static readonly DirectPathImageLocator Instance = new();

    public string? LocateImageFilePath(string reference) =>
        !string.IsNullOrWhiteSpace(reference) && File.Exists(reference) ? reference : null;
}
