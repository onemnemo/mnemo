using Mnemo.Core.Enums;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Packaging;
using Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;
using Mnemo.Infrastructure.Tests.Proofing;
using Mnemo.Infrastructure.Tests.Widgets;

namespace Mnemo.Infrastructure.Tests.Mindmap;

public sealed class MindmapPackageFailureTests : IDisposable
{
    private readonly string _directory = Directory.CreateTempSubdirectory("mnemo-map-package-").FullName;

    public void Dispose() => Directory.Delete(_directory, recursive: true);

    [Theory]
    [InlineData(ImportConflictPolicy.KeepBoth)]
    [InlineData(ImportConflictPolicy.Skip)]
    public async Task A_failed_conflict_check_cannot_replace_the_local_map(ImportConflictPolicy policy)
    {
        await using var maps = new MindmapTestHarness();
        var map = (await maps.Service.CreateAsync("Original")).Value!;
        var package = Packages(maps);
        var path = Path.Combine(_directory, "map.mnemo");
        Assert.True((await package.ExportAsync(path, new MnemoPackageExportOptions())).IsSuccess);
        Assert.True((await maps.Service.RenameAsync(map.Id, "Local edits")).IsSuccess);
        var before = (await maps.Service.GetAsync(map.Id)).Value!;

        // The list reads the star column. The individual document read and write do not.
        await maps.DamageAsync("ALTER TABLE Mindmaps DROP COLUMN IsFavorite;", map.Id);
        Assert.False((await maps.Service.ListAsync()).IsSuccess);
        Assert.True((await maps.Service.GetAsync(map.Id)).IsSuccess);

        var result = await package.ImportAsync(path, new MnemoPackageImportOptions { ConflictPolicy = policy });

        var after = (await maps.Service.GetAsync(map.Id)).Value!;
        Assert.Equal("Local edits", after.Title);
        Assert.Equal(before.Revision, after.Revision);
        Assert.False(result.IsSuccess);
    }

    [Theory]
    [InlineData("library")]
    [InlineData("selected")]
    [InlineData("all")]
    [InlineData("missing")]
    [InlineData("folders")]
    [InlineData("cancelled")]
    public async Task An_incomplete_export_preserves_the_previous_package(string fault)
    {
        await using var maps = new MindmapTestHarness();
        var map = (await maps.Service.CreateAsync("First")).Value!;
        var other = (await maps.Service.CreateAsync("Second")).Value!;
        var package = Packages(maps);
        var path = Path.Combine(_directory, "map.mnemo");
        var options = new MnemoPackageExportOptions();
        Assert.True((await package.ExportAsync(path, options)).IsSuccess);
        var previous = await File.ReadAllBytesAsync(path);
        using var cancel = new CancellationTokenSource();

        switch (fault)
        {
            case "library":
                await maps.DamageAsync("ALTER TABLE Mindmaps DROP COLUMN LinkedDecksJson;", map.Id);
                Assert.False((await maps.Service.GetLibraryAsync()).IsSuccess);
                break;
            case "selected":
            case "all":
                if (fault == "selected")
                    options.PayloadOptions[MnemoPayloadOptionKeys.MapIds] = new[] { map.Id, other.Id };
                await maps.DamageAsync("UPDATE Mindmaps SET Doc = '{' WHERE Id = $id;", map.Id);
                Assert.Single((await maps.Service.GetLibraryAsync()).Value!);
                break;
            case "missing":
                options.PayloadOptions[MnemoPayloadOptionKeys.MapIds] = new[] { map.Id, "gone" };
                break;
            case "folders":
                await maps.DamageAsync("ALTER TABLE LibraryFolders RENAME TO Unavailable;", map.Id);
                Assert.False((await maps.Service.GetFoldersAsync()).IsSuccess);
                break;
            case "cancelled":
                cancel.Cancel();
                break;
        }

        var result = await package.ExportAsync(path, options, cancel.Token);

        Assert.False(result.IsSuccess);
        Assert.Equal(previous, await File.ReadAllBytesAsync(path));
        Assert.Equal([path], Directory.GetFiles(_directory));
    }

    private static MnemoPackageService Packages(MindmapTestHarness maps) =>
        new([new MindmapsMnemoPayloadHandler(maps.Service, maps.Store, maps.Store, new TestLogger(), TestImages.Store())],
            new MemorySettings(), new TestLogger());
}
