using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Enums;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Mindmap;
using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;
using Mnemo.Infrastructure.Tests.Widgets;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Mindmap;

public sealed class MindmapsMnemoPayloadHandlerTests
{
    [Fact]
    public async Task RoundTrip_RestoresMapWithSameIdAndNodes()
    {
        await using var source = new MindmapTestHarness();
        await using var target = new MindmapTestHarness();
        var map = (await source.Service.CreateAsync("Alpha", new[]
        {
            new MindmapNodeSpec { Text = "R", Children = new[] { new MindmapNodeSpec { Text = "C" } } },
        })).Value!;

        var result = await RoundTripAsync(source, target);

        Assert.Equal(1, result.ImportedCount);
        var restored = (await target.Service.GetAsync(map.Id)).Value!;
        Assert.Equal("Alpha", restored.Title);
        Assert.Equal(2, restored.Elements.Count(e => e.Kind == ElementKind.Node));
    }

    [Fact]
    public async Task RoundTrip_PreservesLineGeometryAndRotation()
    {
        await using var source = new MindmapTestHarness();
        await using var target = new MindmapTestHarness();
        var map = (await source.Service.CreateAsync("Alpha", new[] { new MindmapNodeSpec { Text = "Target" } })).Value!;
        var targetId = map.Elements.Single().Id;
        var added = (await source.Service.ApplyAsync(map.Id, map.Revision, new MindmapEditOp[]
        {
            new AddElementOp
            {
                Ref = "line",
                Kind = ElementKind.Shape,
                Content = new ShapeContent
                {
                    Shape = ShapeType.Arrow,
                    Text = "Flow",
                    Thickness = 7,
                    StartCap = ArrowCap.Dot,
                    EndCap = ArrowCap.Arrow,
                    Line = new LineGeometry
                    {
                        Start = new CanvasPoint(8, 8),
                        End = new CanvasPoint(112, 52),
                        Bend = new CanvasPoint(60, 80),
                        EndAt = new LineAttachment { ElementId = targetId, Side = AnchorSide.Left },
                    },
                },
            },
            new AddElementOp
            {
                Ref = "shape",
                Kind = ElementKind.Shape,
                Content = new ShapeContent { Shape = ShapeType.Diamond, Rotation = 315 },
            },
        })).Value!;

        Assert.True(added.Success);
        await RoundTripAsync(source, target);

        var restored = (await target.Service.GetAsync(map.Id)).Value!;
        var line = Assert.IsType<ShapeContent>(restored.Elements.Single(e => e.Id == added.CreatedIds["line"]).Content);
        Assert.Equal(7, line.Thickness);
        Assert.Equal(ArrowCap.Dot, line.StartCap);
        Assert.Equal(ArrowCap.Arrow, line.EndCap);
        Assert.Equal(new CanvasPoint(60, 80), line.Line!.Bend);
        Assert.Equal(new LineAttachment { ElementId = targetId, Side = AnchorSide.Left }, line.Line.EndAt);
        var shape = Assert.IsType<ShapeContent>(restored.Elements.Single(e => e.Id == added.CreatedIds["shape"]).Content);
        Assert.Equal(315, shape.Rotation);
    }

    [Fact]
    public async Task RoundTrip_PreservesImageCropAndAnEmptyImage()
    {
        await using var source = new MindmapTestHarness();
        await using var target = new MindmapTestHarness();
        var map = (await source.Service.CreateAsync("Alpha")).Value!;
        var crop = new ImageCrop(0.25, 0, 0.5, 1, 0.75);
        var added = (await source.Service.ApplyAsync(map.Id, map.Revision, new MindmapEditOp[]
        {
            new AddElementOp { Ref = "cropped", Kind = ElementKind.Image, Content = new CanvasImageContent { AssetId = "pic.png", Crop = crop } },
            new AddElementOp { Ref = "empty", Kind = ElementKind.Image, Content = new CanvasImageContent { AssetId = "" } },
        })).Value!;

        Assert.True(added.Success);
        await RoundTripAsync(source, target);

        var restored = (await target.Service.GetAsync(map.Id)).Value!;
        var cropped = Assert.IsType<CanvasImageContent>(restored.Elements.Single(e => e.Id == added.CreatedIds["cropped"]).Content);
        Assert.Equal(crop, cropped.Crop);
        var empty = Assert.IsType<CanvasImageContent>(restored.Elements.Single(e => e.Id == added.CreatedIds["empty"]).Content);
        Assert.Equal(string.Empty, empty.AssetId);
    }

    [Fact]
    public async Task RoundTrip_RestoresFolderMembership()
    {
        await using var source = new MindmapTestHarness();
        await using var target = new MindmapTestHarness();
        await source.Service.SaveFolderAsync(new MindmapFolder("f1", "Folder", null, 0));
        var map = (await source.Service.CreateAsync("Alpha")).Value!;
        await source.Service.MoveToFolderAsync(map.Id, "f1");

        await RoundTripAsync(source, target);

        var folders = (await target.Service.GetFoldersAsync()).Value!;
        Assert.Contains(folders, f => f.Id == "f1" && f.Name == "Folder");
        var entry = (await target.Service.GetLibraryAsync()).Value!.Single(e => e.Document.Id == map.Id);
        Assert.Equal("f1", entry.FolderId);
    }

    [Fact]
    public async Task RoundTrip_KeepsTheFavourite()
    {
        await using var source = new MindmapTestHarness();
        await using var target = new MindmapTestHarness();
        var starred = (await source.Service.CreateAsync("Alpha")).Value!;
        var plain = (await source.Service.CreateAsync("Beta")).Value!;
        await source.Service.SetFavoriteAsync(starred.Id, true);

        await RoundTripAsync(source, target);

        var listed = (await target.Service.ListAsync()).Value!;
        Assert.True(listed.Single(s => s.Id == starred.Id).IsFavorite);
        Assert.False(listed.Single(s => s.Id == plain.Id).IsFavorite);
    }

    [Fact]
    public async Task Import_ReadsAPackageWrittenBeforeFavourites()
    {
        await using var source = new MindmapTestHarness();
        await using var target = new MindmapTestHarness();
        var map = (await source.Service.CreateAsync("Alpha")).Value!;
        await source.Service.SetFavoriteAsync(map.Id, true);
        var files = new Dictionary<string, byte[]>((await ExportHandler(source).ExportAsync(Context())).Files);
        files["mindmaps.db"] = DropFavoriteColumn(files["mindmaps.db"]);

        var result = await ImportAsync(target, files);

        Assert.Equal(1, result.ImportedCount);
        Assert.False((await target.Service.ListAsync()).Value!.Single().IsFavorite);
    }

    [Fact]
    public async Task Import_Replace_ClearsAStarThePackageDoesNotHave()
    {
        await using var source = new MindmapTestHarness();
        await using var target = new MindmapTestHarness();
        var map = (await source.Service.CreateAsync("Alpha")).Value!;
        var files = (await ExportHandler(source).ExportAsync(Context())).Files;
        await ImportAsync(target, files);
        await target.Service.SetFavoriteAsync(map.Id, true);

        await ImportAsync(target, files, ImportConflictPolicy.Replace);

        Assert.False((await target.Service.ListAsync()).Value!.Single(s => s.Id == map.Id).IsFavorite);
    }

    [Fact]
    public async Task Import_MapIdCollision_RegeneratesIdAndKeepsElementIds()
    {
        await using var source = new MindmapTestHarness();
        await using var target = new MindmapTestHarness();
        var map = (await source.Service.CreateAsync("Alpha", new[] { new MindmapNodeSpec { Text = "R" } })).Value!;
        var files = (await ExportHandler(source).ExportAsync(Context())).Files;

        var first = await ImportAsync(target, files);
        var second = await ImportAsync(target, files);

        Assert.Equal(1, first.ImportedCount);
        Assert.Equal(1, second.DuplicatedCount);

        var summaries = (await target.Service.ListAsync()).Value!;
        Assert.Equal(2, summaries.Count);

        var original = (await target.Service.GetAsync(map.Id)).Value!;
        var duplicateId = summaries.Select(s => s.Id).Single(id => id != map.Id);
        var duplicate = (await target.Service.GetAsync(duplicateId)).Value!;
        Assert.Equal(
            original.Elements.Select(e => e.Id).OrderBy(x => x, StringComparer.Ordinal),
            duplicate.Elements.Select(e => e.Id).OrderBy(x => x, StringComparer.Ordinal));

        Assert.Equal("Alpha", original.Title);
        Assert.Equal("Alpha (2)", duplicate.Title);
    }

    [Fact]
    public async Task Import_ReplacingAnOpenMap_MovesTheRevisionForwardAndAnnouncesItself()
    {
        await using var source = new MindmapTestHarness();
        await using var target = new MindmapTestHarness();
        var map = (await source.Service.CreateAsync("Alpha", new[] { new MindmapNodeSpec { Text = "Imported" } })).Value!;
        var files = (await ExportHandler(source).ExportAsync(Context())).Files;

        await ImportAsync(target, files);
        var before = (await target.Service.GetAsync(map.Id)).Value!;

        MindmapChangedEventArgs? seen = null;
        target.Service.Changed += (_, e) => seen = e;
        var result = await ImportAsync(target, files, ImportConflictPolicy.Replace);

        Assert.Equal(1, result.ImportedCount);
        var after = (await target.Service.GetAsync(map.Id)).Value!;
        Assert.True(after.Revision > before.Revision);
        Assert.NotNull(seen);
        Assert.Equal(map.Id, seen!.MapId);
        Assert.NotNull(seen.Change);
        Assert.Equal(before.Revision, seen.Change!.BaseRevision);
    }

    [Fact]
    public async Task Import_ReplacingAMap_MakesAnEditComposedBeforeItConflict()
    {
        await using var source = new MindmapTestHarness();
        await using var target = new MindmapTestHarness();
        var map = (await source.Service.CreateAsync("Alpha", new[] { new MindmapNodeSpec { Text = "R" } })).Value!;
        var files = (await ExportHandler(source).ExportAsync(Context())).Files;
        await ImportAsync(target, files);

        var imported = (await target.Service.GetAsync(map.Id)).Value!;
        var rootId = imported.Elements.Single().Id;
        await target.Service.ApplyAsync(map.Id, imported.Revision, new MindmapEditOp[] { new SetOp { Id = rootId, Text = "user typed this" } });
        var before = (await target.Service.GetAsync(map.Id)).Value!;

        await ImportAsync(target, files, ImportConflictPolicy.Replace);

        var stale = (await target.Service.ApplyAsync(map.Id, before.Revision, new MindmapEditOp[]
        {
            new SetOp { Id = rootId, Text = "and then this" },
        })).Value!;

        Assert.False(stale.Success);
        Assert.Equal(MindmapEditErrorCode.RevConflict, stale.Error!.Code);
        Assert.Contains(rootId, stale.Error.ContendedIds!);
    }

    [Fact]
    public async Task RoundTrip_EmbedsAndRestoresUserTemplate()
    {
        await using var source = new MindmapTestHarness();
        await using var target = new MindmapTestHarness();
        await source.Store.SaveStyleTemplateAsync(new StyleTemplate { Id = "user-x", Name = "My Template" });
        await source.Service.CreateAsync("Alpha", null, null, "user-x");

        await RoundTripAsync(source, target);

        var templates = await target.Store.GetStyleTemplatesAsync();
        Assert.Contains(templates, t => t.Id == "user-x" && t.Name == "My Template");
    }

    [Fact]
    public async Task Import_TemplateIdExistsLocally_KeepsLocalTemplate()
    {
        await using var source = new MindmapTestHarness();
        await using var target = new MindmapTestHarness();
        await source.Store.SaveStyleTemplateAsync(new StyleTemplate { Id = "user-x", Name = "Imported" });
        await source.Service.CreateAsync("Alpha", null, null, "user-x");
        await target.Store.SaveStyleTemplateAsync(new StyleTemplate { Id = "user-x", Name = "Local" });

        await RoundTripAsync(source, target);

        var kept = (await target.Store.GetStyleTemplatesAsync()).Single(t => t.Id == "user-x");
        Assert.Equal("Local", kept.Name);
    }

    [Fact]
    public async Task Export_MissingImageAsset_DoesNotThrow()
    {
        await using var source = new MindmapTestHarness();
        var map = (await source.Service.CreateAsync("Alpha")).Value!;
        await source.Service.ApplyAsync(map.Id, map.Revision, new MindmapEditOp[]
        {
            new AddElementOp { Kind = ElementKind.Image, X = 0, Y = 0, Content = new CanvasImageContent { AssetId = $"gone-{Guid.NewGuid():N}.png" } },
        });

        var export = await ExportHandler(source).ExportAsync(Context());

        Assert.True(export.Files.ContainsKey("mindmaps.db"));
        Assert.Equal(1, export.ItemCount);
        Assert.DoesNotContain(export.Files.Keys, k => k.StartsWith("assets/images/", StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public async Task RoundTrip_SharedImage_TravelsWhereOlderBuildsLookAndRestoresIntoTheSharedDirectory()
    {
        await using var source = new MindmapTestHarness();
        await using var target = new MindmapTestHarness();
        var from = TestImages.Store(Path.Combine(Path.GetTempPath(), $"mnemo-mm-shared-{Guid.NewGuid():N}"));
        var to = TestImages.Store(Path.Combine(Path.GetTempPath(), $"mnemo-mm-shared-{Guid.NewGuid():N}"));
        var assetId = await from.SaveAsync(new MemoryStream([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 4]));
        var map = (await source.Service.CreateAsync("Alpha")).Value!;
        await source.Service.ApplyAsync(map.Id, map.Revision, new MindmapEditOp[]
        {
            new AddElementOp { Kind = ElementKind.Image, X = 0, Y = 0, Content = new CanvasImageContent { AssetId = assetId } },
        });

        var files = (await new MindmapsMnemoPayloadHandler(source.Service, source.Store, source.Store, new TestLogger(), from).ExportAsync(Context())).Files;
        await new MindmapsMnemoPayloadHandler(target.Service, target.Store, target.Store, new TestLogger(), to).ImportAsync(new MnemoPayloadImportContext
        {
            Entry = new MnemoPackageEntry { PayloadType = "mindmaps", Path = "payloads/mindmaps", SchemaVersion = 2 },
            Options = new MnemoPackageImportOptions { ConflictPolicy = ImportConflictPolicy.KeepBoth },
            Files = files,
        });

        Assert.Equal(["assets/images/" + assetId], files.Keys.Where(k => k.StartsWith("assets/", StringComparison.Ordinal)));
        Assert.True(File.Exists(Path.Combine(to.Directory, assetId)));
    }

    [Fact]
    public async Task Export_SelectedMapIds_ExportsOnlySelected()
    {
        await using var source = new MindmapTestHarness();
        await using var target = new MindmapTestHarness();
        var keep = (await source.Service.CreateAsync("Keep")).Value!;
        await source.Service.CreateAsync("Drop");

        var options = new MnemoPackageExportOptions();
        options.PayloadOptions["mindmaps.mapIds"] = new[] { keep.Id };
        var export = await ExportHandler(source).ExportAsync(new MnemoPayloadExportContext { Options = options });
        Assert.Equal(1, export.ItemCount);

        await ImportAsync(target, export.Files);
        var titles = (await target.Service.ListAsync()).Value!.Select(m => m.Title).ToList();
        Assert.Equal(new[] { "Keep" }, titles);
    }

    [Fact]
    public async Task RoundTrip_SelectedMapInANestedFolder_RestoresTheWholeChain()
    {
        await using var source = new MindmapTestHarness();
        await using var target = new MindmapTestHarness();
        await source.Service.SaveFolderAsync(new MindmapFolder("f1", "Geology", null, 0));
        await source.Service.SaveFolderAsync(new MindmapFolder("f2", "Rocks", "f1", 0));
        await source.Service.SaveFolderAsync(new MindmapFolder("f3", "Igneous", "f2", 0));
        var map = (await source.Service.CreateAsync("Alpha", folderId: "f3")).Value!;

        var options = new MnemoPackageExportOptions();
        options.PayloadOptions["mindmaps.mapIds"] = new[] { map.Id };
        var export = await ExportHandler(source).ExportAsync(new MnemoPayloadExportContext { Options = options });
        await ImportAsync(target, export.Files);

        var folders = (await target.Service.GetFoldersAsync()).Value!;
        Assert.Equal("f2", folders.Single(f => f.Id == "f3").ParentId);
        Assert.Equal("f1", folders.Single(f => f.Id == "f2").ParentId);
        Assert.Null(folders.Single(f => f.Id == "f1").ParentId);
    }

    [Fact]
    public async Task Import_NestedFoldersThatAlreadyExist_AreReusedAndTheMapJoinsThem()
    {
        await using var source = new MindmapTestHarness();
        await using var target = new MindmapTestHarness();
        await source.Service.SaveFolderAsync(new MindmapFolder("f1", "Geology", null, 0));
        await source.Service.SaveFolderAsync(new MindmapFolder("f2", "Rocks", "f1", 0));
        var map = (await source.Service.CreateAsync("Alpha", folderId: "f2")).Value!;
        var files = (await ExportHandler(source).ExportAsync(Context())).Files;

        await ImportAsync(target, files);
        await ImportAsync(target, files);

        var folders = (await target.Service.GetFoldersAsync()).Value!;
        Assert.Equal(2, folders.Count);
        Assert.Equal("f1", folders.Single(f => f.Id == "f2").ParentId);

        var copiedMap = (await target.Service.ListAsync()).Value!.Single(m => m.Id != map.Id);
        var entry = (await target.Service.GetLibraryAsync()).Value!.Single(e => e.Document.Id == copiedMap.Id);
        Assert.Equal("f2", entry.FolderId);
    }

    [Fact]
    public async Task Import_PayloadFromANewerBuild_IsRefusedRatherThanReadAnyway()
    {
        await using var source = new MindmapTestHarness();
        await using var target = new MindmapTestHarness();
        await source.Service.CreateAsync("Alpha");
        var export = await ExportHandler(source).ExportAsync(Context());

        var result = await ImportAsync(target, export.Files, schemaVersion: export.SchemaVersion + 1);

        Assert.Equal(0, result.ImportedCount);
        Assert.Empty((await target.Service.ListAsync()).Value!);
        Assert.Contains(result.Warnings, w => w.Key == "MindmapPackageTooNew");
    }

    [Fact]
    public async Task Inspect_CountsMapsAlreadyInTheLibrary()
    {
        await using var source = new MindmapTestHarness();
        await using var target = new MindmapTestHarness();
        await source.Service.CreateAsync("Alpha");
        await source.Service.CreateAsync("Beta");
        var export = await ExportHandler(source).ExportAsync(Context());
        await ImportAsync(target, export.Files, schemaVersion: export.SchemaVersion);
        await target.Service.CreateAsync("Local");

        var evidence = await new MindmapsMnemoPayloadHandler(target.Service, target.Store, target.Store, new TestLogger(), TestImages.Store())
            .InspectAsync(new MnemoPayloadImportContext
            {
                Entry = new MnemoPackageEntry { PayloadType = "mindmaps", Path = "payloads/mindmaps", SchemaVersion = export.SchemaVersion },
                Options = new MnemoPackageImportOptions(),
                Files = export.Files,
            });

        Assert.Equal(2, evidence.InPackage);
        Assert.Equal(2, evidence.AlreadyHere);
        Assert.Equal(1, evidence.MissingFromPackage);
        Assert.Equal(3, (await target.Service.ListAsync()).Value!.Count);
    }

    [Fact]
    public async Task Export_AdvancesThePayloadVersionForLineGeometry()
    {
        await using var source = new MindmapTestHarness();
        await source.Service.CreateAsync("Alpha");

        var export = await ExportHandler(source).ExportAsync(Context());

        Assert.Equal(2, export.SchemaVersion);
    }

    [Fact]
    public async Task Import_UnreadablePayloadDatabase_WarnsInsteadOfThrowing()
    {
        await using var target = new MindmapTestHarness();
        var files = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase)
        {
            ["mindmaps.db"] = "this is not a database"u8.ToArray(),
        };

        var result = await ImportAsync(target, files);

        Assert.Equal(0, result.ImportedCount);
        Assert.NotEmpty(result.Warnings);
    }

    [Fact]
    public async Task Import_OneUnreadableMapRow_StillImportsTheRest()
    {
        await using var source = new MindmapTestHarness();
        await using var target = new MindmapTestHarness();
        await source.Service.CreateAsync("Alpha");
        var good = (await source.Service.CreateAsync("Beta")).Value!;
        var files = (await ExportHandler(source).ExportAsync(Context())).Files;
        files["mindmaps.db"] = DamageOneMap(files["mindmaps.db"], keepId: good.Id);

        var result = await ImportAsync(target, files);

        Assert.Equal(1, result.ImportedCount);
        Assert.Equal("Beta", (await target.Service.ListAsync()).Value!.Single().Title);
        Assert.NotEmpty(result.Warnings);
    }

    private static MindmapsMnemoPayloadHandler ExportHandler(MindmapTestHarness h) =>
        new(h.Service, h.Store, h.Store, new TestLogger(), TestImages.Store());

    private static MnemoPayloadExportContext Context() =>
        new() { Options = new MnemoPackageExportOptions() };

    private static Task<MnemoPayloadImportResult> ImportAsync(
        MindmapTestHarness target,
        IReadOnlyDictionary<string, byte[]> files,
        ImportConflictPolicy policy = ImportConflictPolicy.KeepBoth,
        int schemaVersion = 1) =>
        new MindmapsMnemoPayloadHandler(target.Service, target.Store, target.Store, new TestLogger(), TestImages.Store()).ImportAsync(new MnemoPayloadImportContext
        {
            Entry = new MnemoPackageEntry { PayloadType = "mindmaps", Path = "payloads/mindmaps", SchemaVersion = schemaVersion },
            Options = new MnemoPackageImportOptions { ConflictPolicy = policy },
            Files = files,
        });

    private static byte[] DropFavoriteColumn(byte[] database)
    {
        var path = Path.Combine(Path.GetTempPath(), $"mnemo-mm-old-{Guid.NewGuid():N}.db");
        try
        {
            File.WriteAllBytes(path, database);
            using (var connection = new SqliteConnection($"Data Source={path};Pooling=False"))
            {
                connection.Open();
                using var command = connection.CreateCommand();
                command.CommandText = "ALTER TABLE Maps DROP COLUMN IsFavorite";
                command.ExecuteNonQuery();
            }

            return File.ReadAllBytes(path);
        }
        finally
        {
            try { File.Delete(path); } catch (IOException) { }
        }
    }

    private static byte[] DamageOneMap(byte[] database, string keepId)
    {
        var path = Path.Combine(Path.GetTempPath(), $"mnemo-mm-damage-{Guid.NewGuid():N}.db");
        try
        {
            File.WriteAllBytes(path, database);
            using (var connection = new SqliteConnection($"Data Source={path};Pooling=False"))
            {
                connection.Open();
                using var command = connection.CreateCommand();
                command.CommandText = "UPDATE Maps SET Json = '{\"schemaVersion\":2,' WHERE MapId <> $keep";
                command.Parameters.AddWithValue("$keep", keepId);
                command.ExecuteNonQuery();
            }

            return File.ReadAllBytes(path);
        }
        finally
        {
            try { File.Delete(path); } catch (IOException) { }
        }
    }

    private static async Task<MnemoPayloadImportResult> RoundTripAsync(
        MindmapTestHarness source, MindmapTestHarness target, ImportConflictPolicy policy = ImportConflictPolicy.KeepBoth)
    {
        var export = await ExportHandler(source).ExportAsync(Context());
        return await ImportAsync(target, export.Files, policy, export.SchemaVersion);
    }
}
