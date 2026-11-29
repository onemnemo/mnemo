using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Services.Updates;
using Mnemo.Infrastructure.Tests.Widgets;
using NuGet.Versioning;
using Velopack;

namespace Mnemo.Infrastructure.Tests.Services.Updates;

public sealed class VelopackUpdateServiceTests
{
    private const string ChannelKey = "Updates.Channel";

    [Fact]
    public async Task TheChannelIsSeededFromTheInstalledChannelOnFirstRun()
    {
        var settings = new SettingsService(new InMemoryStorageProvider());
        using var service = new VelopackUpdateService(new TestLogger(), settings);

        Assert.True(await service.SeedChannelIfAbsentAsync(() => UpdateChannels.Nightly));

        Assert.Equal(UpdateChannels.Nightly, await settings.GetAsync<string?>(ChannelKey));
    }

    [Fact]
    public async Task AStoredChannelIsNeverOverwritten()
    {
        var settings = new SettingsService(new InMemoryStorageProvider());
        await settings.SetAsync(ChannelKey, UpdateChannels.Beta);
        using var service = new VelopackUpdateService(new TestLogger(), settings);

        var asked = false;
        Assert.False(await service.SeedChannelIfAbsentAsync(() =>
        {
            asked = true;
            return UpdateChannels.Nightly;
        }));

        Assert.Equal(UpdateChannels.Beta, await settings.GetAsync<string?>(ChannelKey));
        Assert.False(asked);
    }

    [Fact]
    public async Task NothingIsWrittenWhenTheInstalledChannelCannotBeRead()
    {
        var settings = new SettingsService(new InMemoryStorageProvider());
        using var service = new VelopackUpdateService(new TestLogger(), settings);

        Assert.False(await service.SeedChannelIfAbsentAsync(() => null));

        Assert.False(await settings.ExistsAsync(ChannelKey));
    }

    [Fact]
    public async Task NothingIsWrittenWhenTheStoredChannelCannotBeRead()
    {
        var storage = new InMemoryStorageProvider();
        storage.Seed(ChannelKey, "{ not valid json");
        var settings = new SettingsService(storage);
        using var service = new VelopackUpdateService(new TestLogger(), settings);

        var asked = false;
        Assert.False(await service.SeedChannelIfAbsentAsync(() =>
        {
            asked = true;
            return UpdateChannels.Nightly;
        }));

        Assert.False(asked);
        Assert.Equal("{ not valid json", storage.Raw[ChannelKey]);
    }

    [Fact]
    public async Task ADownloadWithoutACheckIsRefusedBeforeTheNetwork()
    {
        using var service = new VelopackUpdateService(new TestLogger(), new SettingsService(new InMemoryStorageProvider()));

        var result = await service.DownloadUpdatesAsync(
            new AppUpdateInfo("0.9.0", null, null, false), progress: null);

        Assert.False(result.IsSuccess);
    }

    [Fact]
    public async Task ADownloadForADifferentVersionThanThePendingOneIsRefused()
    {
        using var service = new VelopackUpdateService(new TestLogger(), new SettingsService(new InMemoryStorageProvider()));
        service.SetPendingUpdateForTests(PendingUpdate("0.9.0"));

        var result = await service.DownloadUpdatesAsync(
            new AppUpdateInfo("0.9.1", null, null, false), progress: null);

        Assert.False(result.IsSuccess);
        Assert.Contains("different version", result.ErrorMessage);
    }

    [Fact]
    public void AnApplyWithNothingPendingReportsFailureRatherThanReturningQuietly()
    {
        using var service = new VelopackUpdateService(new TestLogger(), new SettingsService(new InMemoryStorageProvider()));

        Assert.False(service.ApplyUpdatesAndRestart().IsSuccess);
    }

    private static Velopack.UpdateInfo PendingUpdate(string version)
    {
        var asset = new VelopackAsset
        {
            PackageId = "Mnemo",
            Version = SemanticVersion.Parse(version),
            FileName = $"Mnemo-{version}-full.nupkg",
        };

        return new Velopack.UpdateInfo(asset, false, asset, []);
    }
}
