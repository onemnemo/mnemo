using System;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Proofing;
using Mnemo.Core.Services.Proofing;
using Mnemo.Infrastructure.Modules.Proofing;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Proofing;

public sealed class ProofingServiceLanguagesTests
{
    private static readonly string[] English = ["en-US"];
    private static readonly string[] Both = ["en-US", "es-ES"];

    private static ProofingService Service(MemorySettings settings, params IProofingEngine[] engines) =>
        new(
            new ProofingEngineRegistry(engines),
            new ProofingDictionaryCatalog(),
            new PersonalDictionaryService(settings),
            new NoteIgnoreService(settings),
            new NoteLanguageService(settings),
            settings);

    [Fact]
    public async Task StatusRowsCarrySourceRemovableRevisionAndAreAllInstalled()
    {
        var data = ProofingDictionaryFiles.NewDataRoot();
        try
        {
            ProofingDictionaryFiles.WriteImported(data, "de-DE", "de_DE", "hallo");
            var catalog = new ProofingDictionaryCatalog(ProofingDictionaryFiles.BundledRoot, data);
            var settings = new MemorySettings();
            var windows = new StubProofingEngine(["nb-NO"])
            {
                EngineId = "windows",
                Source = ProofingLanguageSource.System,
                PriorityValue = 200,
            };
            var service = new ProofingService(
                new ProofingEngineRegistry([new HunspellProofingEngine(catalog, new SilentLogger()), windows]),
                catalog,
                new PersonalDictionaryService(settings),
                new NoteIgnoreService(settings),
                new NoteLanguageService(settings),
                settings);

            var status = await service.GetStatusAsync(null, CancellationToken.None);

            Assert.Equal(["de-DE", "en-US", "es-ES", "nb-NO"], status.Languages.Select(l => l.Id).Order());
            Assert.All(status.Languages, l => Assert.True(l.Installed));

            var imported = status.Languages.Single(l => l.Id == "de-DE");
            Assert.Equal(ProofingLanguageSource.Imported, imported.Source);
            Assert.True(imported.Removable);
            Assert.Equal(catalog.Find("de-DE")!.Revision, imported.Revision);
            Assert.Equal("Germany", imported.Region);

            var system = status.Languages.Single(l => l.Id == "nb-NO");
            Assert.Equal(ProofingLanguageSource.System, system.Source);
            Assert.False(system.Removable);
            Assert.False(system.Bundled);
            Assert.Equal("Norway", system.Region);

            var bundled = status.Languages.Single(l => l.Id == "es-ES");
            Assert.Equal(ProofingLanguageSource.Bundled, bundled.Source);
            Assert.False(bundled.Removable);
        }
        finally
        {
            Directory.Delete(data, recursive: true);
        }
    }

    [Fact]
    public async Task ALanguageNobodyAskedForIsReadyAndAWantedOneLoads()
    {
        var engine = new StubProofingEngine(Both) { Ready = false };
        var service = Service(new MemorySettings(), engine);

        var status = await service.GetStatusAsync(null, CancellationToken.None);

        Assert.Equal(ProofingLanguageState.Loading, status.Languages.Single(l => l.Id == "en-US").State);
        Assert.Equal(ProofingLanguageState.Ready, status.Languages.Single(l => l.Id == "es-ES").State);
    }

    [Fact]
    public async Task AFailedLanguageIsBrokenWhetherOrNotItIsWanted()
    {
        var engine = new StubProofingEngine(Both);
        engine.Unreadable.Add("es-ES");
        var service = Service(new MemorySettings(), engine);

        var status = await service.GetStatusAsync(null, CancellationToken.None);

        var broken = status.Languages.Single(l => l.Id == "es-ES");
        Assert.Equal(ProofingLanguageState.Broken, broken.State);
        Assert.Equal(ProofingLanguageState.Ready, status.Languages.Single(l => l.Id == "en-US").State);
    }

    [Fact]
    public async Task SuggestionsAreMergedOneFromEachLanguageInTurnWithoutDuplicates()
    {
        var engine = new StubProofingEngine(Both);
        engine.SuggestionsFor["en-US"] = ["the", "then", "they", "tea", "ten"];
        engine.SuggestionsFor["es-ES"] = ["el", "the", "te"];
        var service = Service(new MemorySettings(), engine);

        var fixes = await service.SuggestAsync(Both, "teh", 0, 3, null, CancellationToken.None);

        Assert.Equal(["the", "el", "then", "they", "te", "tea", "ten"], fixes.Select(f => f.Replacement));
    }

    [Fact]
    public async Task SuggestionsAreCappedAtEight()
    {
        var engine = new StubProofingEngine(Both);
        engine.SuggestionsFor["en-US"] = [.. Enumerable.Range(0, 10).Select(i => $"en{i}")];
        engine.SuggestionsFor["es-ES"] = [.. Enumerable.Range(0, 10).Select(i => $"es{i}")];
        var service = Service(new MemorySettings(), engine);

        var fixes = await service.SuggestAsync(Both, "teh", 0, 3, null, CancellationToken.None);

        Assert.Equal(["en0", "es0", "en1", "es1", "en2", "es2", "en3", "es3"], fixes.Select(f => f.Replacement));
    }

    [Fact]
    public async Task ALanguageWithNoSuggestionsDoesNotBlockTheOthers()
    {
        var engine = new StubProofingEngine(Both);
        engine.SuggestionsFor["en-US"] = [];
        engine.SuggestionsFor["es-ES"] = ["el"];
        var service = Service(new MemorySettings(), engine);

        var fixes = await service.SuggestAsync(Both, "teh", 0, 3, null, CancellationToken.None);

        Assert.Equal("el", Assert.Single(fixes).Replacement);
    }

    [Fact]
    public async Task TwoConcurrentLanguageWritesBothLand()
    {
        var settings = new MemorySettings { WriteDelay = TimeSpan.FromMilliseconds(30) };
        var service = Service(settings, new StubProofingEngine(["en-US", "es-ES", "nb-NO"]));

        await Task.WhenAll(
            service.AppendLanguageAsync("es-ES", CancellationToken.None),
            service.AppendLanguageAsync("nb-NO", CancellationToken.None));

        var stored = await settings.GetAsync<string[]?>(ProofingService.LanguagesKey, null);
        Assert.Equal(["en-US", "es-ES", "nb-NO"], stored!.Order());
    }

    [Fact]
    public async Task AnAppendStartedAfterASettingsWriteBeganIsNotLost()
    {
        var settings = new MemorySettings { WriteDelay = TimeSpan.FromMilliseconds(30) };
        var service = Service(settings, new StubProofingEngine(["en-US", "es-ES", "nb-NO"]));

        var write = service.SetLanguagesAsync(["en-US", "es-ES"], CancellationToken.None);
        var append = service.AppendLanguageAsync("nb-NO", CancellationToken.None);
        await Task.WhenAll(write, append);

        var stored = await settings.GetAsync<string[]?>(ProofingService.LanguagesKey, null);
        Assert.Contains("nb-NO", stored!);
        Assert.Contains("es-ES", stored!);
    }

    [Fact]
    public async Task SetLanguagesRefusesAnUnknownLanguageAndStoresNothing()
    {
        var settings = new MemorySettings();
        var service = Service(settings, new StubProofingEngine(Both));

        Assert.Null(await service.SetLanguagesAsync(["en-US", "de-DE"], CancellationToken.None));
        Assert.Null(await settings.GetAsync<string[]?>(ProofingService.LanguagesKey, null));

        var stored = await service.SetLanguagesAsync(["ES-es", "en-US", "es-ES"], CancellationToken.None);
        Assert.Equal(["es-ES", "en-US"], stored);
    }

    [Fact]
    public async Task RemoveLanguageDropsItFromTheStoredList()
    {
        var settings = new MemorySettings().Seed(ProofingService.LanguagesKey, new[] { "en-US", "es-ES" });
        var service = Service(settings, new StubProofingEngine(Both));

        await service.RemoveLanguageAsync("ES-es", CancellationToken.None);

        Assert.Equal(English, await settings.GetAsync<string[]?>(ProofingService.LanguagesKey, null));
    }

    private static async Task WithHunspellOnlyAsync(string[] stored, Func<ProofingService, MemorySettings, Task> body)
    {
        var data = ProofingDictionaryFiles.NewDataRoot();
        try
        {
            var catalog = new ProofingDictionaryCatalog(ProofingDictionaryFiles.BundledRoot, data);
            var settings = new MemorySettings().Seed(ProofingService.LanguagesKey, stored);
            var service = new ProofingService(
                new ProofingEngineRegistry([new HunspellProofingEngine(catalog, new SilentLogger())]),
                catalog,
                new PersonalDictionaryService(settings),
                new NoteIgnoreService(settings),
                new NoteLanguageService(settings),
                settings);
            await body(service, settings);
        }
        finally
        {
            Directory.Delete(data, recursive: true);
        }
    }

    [Fact]
    public Task AStoredSetNoneOfWhichResolvesHereFallsBackToTheDefault() =>
        WithHunspellOnlyAsync(["nb-NO"], async (service, _) =>
        {
            Assert.Equal(English, await service.ResolveActiveAsync(CancellationToken.None));
            Assert.Equal(English, (await service.GetStatusAsync(null, CancellationToken.None)).Active);
        });

    [Fact]
    public Task AStoredEmptySetStaysEmpty() =>
        WithHunspellOnlyAsync([], async (service, _) =>
            Assert.Empty(await service.ResolveActiveAsync(CancellationToken.None)));

    [Fact]
    public Task SettingLanguagesKeepsStoredIdsThisMachineDoesNotKnow() =>
        WithHunspellOnlyAsync(["nb-NO"], async (service, settings) =>
        {
            var result = await service.SetLanguagesAsync(["en-US"], CancellationToken.None);

            Assert.Equal(English, result);
            Assert.Equal(["en-US", "nb-NO"], await settings.GetAsync<string[]?>(ProofingService.LanguagesKey, null));
            Assert.Equal(English, await service.ResolveActiveAsync(CancellationToken.None));
        });

    [Fact]
    public Task SwitchingEveryLanguageOffClearsTheStoredSet() =>
        WithHunspellOnlyAsync(["en-US", "nb-NO"], async (service, settings) =>
        {
            await service.SetLanguagesAsync([], CancellationToken.None);

            Assert.Empty((await settings.GetAsync<string[]?>(ProofingService.LanguagesKey, null))!);
            Assert.Empty(await service.ResolveActiveAsync(CancellationToken.None));
        });

    [Fact]
    public Task AppendingALanguageKeepsStoredIdsThisMachineDoesNotKnow() =>
        WithHunspellOnlyAsync(["nb-NO"], async (service, settings) =>
        {
            await service.AppendLanguageAsync("es-ES", CancellationToken.None);

            Assert.Equal(["en-US", "es-ES", "nb-NO"], await settings.GetAsync<string[]?>(ProofingService.LanguagesKey, null));
        });
}
