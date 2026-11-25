using System;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Proofing;
using Mnemo.Infrastructure.Modules.Proofing;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Proofing;

public sealed class ProofingDictionaryCatalogTests : IDisposable
{
    private readonly string _data = ProofingDictionaryFiles.NewDataRoot();

    public void Dispose() => Directory.Delete(_data, recursive: true);

    private ProofingDictionaryCatalog Catalog() => new(ProofingDictionaryFiles.BundledRoot, _data);

    [Fact]
    public void AnImportedFolderIsListedWithItsSourceAndNames()
    {
        ProofingDictionaryFiles.WriteImported(_data, "nb-NO", "nb_NO", "hallo", "verden");

        var entry = Assert.IsType<ProofingDictionaryEntry>(Catalog().Find("NB-no"));

        Assert.Equal("nb-NO", entry.Id);
        Assert.Equal(ProofingLanguageSource.Imported, entry.Source);
        Assert.False(entry.Bundled);
        Assert.True(entry.Installed);
        Assert.Equal("Norway", entry.Region);
        Assert.False(string.IsNullOrWhiteSpace(entry.Name));
    }

    [Fact]
    public void BuildingTheCatalogClearsALeftoverStagingFolder()
    {
        var staging = Path.Combine(_data, ProofingDictionaryCatalog.ImportedFolderName, ProofingDictionaryCatalog.StagingFolderName, "abc");
        Directory.CreateDirectory(staging);
        File.WriteAllText(Path.Combine(staging, "x.dic"), "1");

        _ = Catalog();

        Assert.False(Directory.Exists(Path.GetDirectoryName(staging)));
    }

    [Fact]
    public void ReloadPicksUpAnImportAndDropsARemoval()
    {
        var catalog = Catalog();
        Assert.Null(catalog.Find("nb-NO"));

        var folder = ProofingDictionaryFiles.WriteImported(_data, "nb-NO", "nb_NO", "hallo");
        Assert.Null(catalog.Find("nb-NO"));

        catalog.Reload();
        Assert.NotNull(catalog.Find("nb-NO"));

        Directory.Delete(folder, recursive: true);
        catalog.Reload();
        Assert.Null(catalog.Find("nb-NO"));
    }

    [Fact]
    public void ASnapshotAReaderHoldsIsNotChangedByReload()
    {
        var catalog = Catalog();
        var before = catalog.Entries;

        ProofingDictionaryFiles.WriteImported(_data, "nb-NO", "nb_NO", "hallo");
        catalog.Reload();

        Assert.DoesNotContain(before, e => e.Id == "nb-NO");
        Assert.Contains(catalog.Entries, e => e.Id == "nb-NO");
    }

    [Fact]
    public void ARevisionChangesWhenTheFilesAreReplaced()
    {
        var folder = ProofingDictionaryFiles.WriteImported(_data, "nb-NO", "nb_NO", "hallo");
        var catalog = Catalog();
        var first = catalog.Find("nb-NO")!.Revision;

        File.SetLastWriteTimeUtc(Path.Combine(folder, "nb_NO.dic"), DateTime.UtcNow.AddMinutes(5));
        catalog.Reload();

        Assert.NotEqual(first, catalog.Find("nb-NO")!.Revision);
    }

    [Fact]
    public void AnImportedDictionaryReplacesABundledOneWithTheSameTag()
    {
        ProofingDictionaryFiles.WriteImported(_data, "en-US", "en_US", "hallo");

        var entry = Catalog().Entries.Single(e => e.Id == "en-US");

        Assert.Equal(ProofingLanguageSource.Imported, entry.Source);
    }

    [Fact]
    public void FoldersThatAreNotLanguagesAreIgnored()
    {
        Directory.CreateDirectory(Path.Combine(_data, "Dictionaries", ".staging", "nb-NO"));
        ProofingDictionaryFiles.WriteImported(_data, "not-a-language", "x", "hallo");
        Directory.CreateDirectory(Path.Combine(_data, "Dictionaries", "de-DE"));

        Assert.Equal(["en-US", "es-ES"], Catalog().Entries.Select(e => e.Id).Order());
    }

    [Fact]
    public async Task ReplacingTheFilesAndEvictingMakesTheEngineReadThemAgain()
    {
        var folder = ProofingDictionaryFiles.WriteImported(_data, "nb-NO", "nb_NO", "hallo");
        var catalog = Catalog();
        var engine = new HunspellProofingEngine(catalog, new SilentLogger());

        Assert.Empty(await engine.CheckAsync("nb-NO", "hallo", CancellationToken.None));
        Assert.Single(await engine.CheckAsync("nb-NO", "verden", CancellationToken.None));

        File.WriteAllBytes(Path.Combine(folder, "nb_NO.dic"), ProofingDictionaryFiles.Words("verden"));
        catalog.Reload();
        engine.Evict("nb-NO");

        Assert.False(engine.IsReady("nb-NO"));
        Assert.Empty(await engine.CheckAsync("nb-NO", "verden", CancellationToken.None));
        Assert.Single(await engine.CheckAsync("nb-NO", "hallo", CancellationToken.None));
    }

    [Fact]
    public void TheEngineRanksImportedAboveBundled()
    {
        ProofingDictionaryFiles.WriteImported(_data, "nb-NO", "nb_NO", "hallo");
        var engine = new HunspellProofingEngine(Catalog(), new SilentLogger());

        Assert.Equal(HunspellProofingEngine.ImportedPriority, engine.Priority("nb-NO"));
        Assert.Equal(ProofingLanguageSource.Imported, engine.SourceOf("nb-NO"));
        Assert.Equal(HunspellProofingEngine.BundledPriority, engine.Priority("en-US"));
        Assert.Equal(ProofingLanguageSource.Bundled, engine.SourceOf("en-US"));
    }

    [Theory]
    [InlineData("nb_NO", "nb-NO")]
    [InlineData("de_DE_frami", "de-DE")]
    [InlineData("en", "en")]
    [InlineData("pt-BR", "pt-BR")]
    public void TheIdComesFromTheLeadingLanguageAndRegion(string stem, string expected)
    {
        Assert.True(ProofingLanguageNames.TryParseId(stem, out var id));
        Assert.Equal(expected, id);
    }

    [Theory]
    [InlineData("")]
    [InlineData("hunspell")]
    [InlineData("12_34")]
    [InlineData("qq_QQ_extra_x")]
    [InlineData("..")]
    public void AStemThatNamesNoLanguageIsRefused(string stem)
    {
        Assert.False(ProofingLanguageNames.TryParseId(stem, out _));
    }
}
