using System.IO.Compression;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.ImportExport.Adapters;
using Mnemo.Infrastructure.Services.Packaging;
using Mnemo.Infrastructure.Tests.Proofing;
using Xunit;

namespace Mnemo.Infrastructure.Tests.ImportExport;

/// <summary>A preview that fails has to say what is wrong with the file.</summary>
public sealed class MnemoPackagePreviewReasonTests : IDisposable
{
    private readonly string _path = Path.Combine(Path.GetTempPath(), $"mnemo-preview-{Guid.NewGuid():N}.mnemo");

    public void Dispose() => File.Delete(_path);

    [Fact]
    public async Task AFileThatIsNotAnArchiveIsDamaged()
    {
        await File.WriteAllTextAsync(_path, "not a zip");
        Assert.Equal(TransferReason.Damaged, await ReasonAsync());
    }

    [Fact]
    public async Task AnArchiveWithoutAManifestIsDamaged()
    {
        WriteArchive("readme.txt", "hello");
        Assert.Equal(TransferReason.Damaged, await ReasonAsync());
    }

    [Fact]
    public async Task AnotherPackageVersionIsUnsupported()
    {
        WriteArchive("manifest.json", "{\"format\":\"mnemo-package\",\"version\":2}");
        Assert.Equal(TransferReason.Unsupported, await ReasonAsync());
    }

    [Fact]
    public async Task APackageOverTheLimitsIsNotCalledDamaged()
    {
        WriteArchive("manifest.json", "{\"format\":\"mnemo-package\",\"version\":1}");
        using (var archive = ZipFile.Open(_path, ZipArchiveMode.Update))
        using (var writer = new StreamWriter(archive.CreateEntry("payloads/a").Open()))
            writer.Write("more than nothing");
        Assert.Equal(TransferReason.Unknown, await ReasonAsync(MnemoPackageService.PackageReadLimits.Default with { MaxEntryBytes = 1 }));
    }

    private void WriteArchive(string name, string text)
    {
        using var archive = ZipFile.Open(_path, ZipArchiveMode.Create);
        using var writer = new StreamWriter(archive.CreateEntry(name).Open());
        writer.Write(text);
    }

    private async Task<string> ReasonAsync(MnemoPackageService.PackageReadLimits? limits = null)
    {
        var result = await new MnemoPackageService([], new MemorySettings(), new TestLogger(), limits ?? MnemoPackageService.PackageReadLimits.Default).PreviewAsync(_path);
        Assert.False(result.IsSuccess);
        var warning = MnemoPackagePreviewWarning.PreviewFailed(result.ErrorMessage, result.Exception);
        Assert.Equal("PackagePreviewFailed", warning.Key);
        return warning.Params["error"];
    }
}
