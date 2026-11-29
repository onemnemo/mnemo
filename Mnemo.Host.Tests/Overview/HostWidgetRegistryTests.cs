using Microsoft.Extensions.DependencyInjection;
using Mnemo.Host.Composition;
using Mnemo.Infrastructure.Services.Widgets;
using Xunit;

namespace Mnemo.Host.Tests.Overview;

public sealed class HostWidgetRegistryTests
{
    private static readonly string[] MigratableWidgetIds =
    [
        "mnemo.flashcard-stats",
        "mnemo.recent-decks",
        "mnemo.recent-notes",
        "mnemo.study-goals",
        "mnemo.usage-summary"
    ];

    [Fact]
    public void TheStartupPassRegistersWidgets()
    {
        Assert.NotEmpty(RegisterAsStartupDoes().AvailableDescriptors);
    }

    [Fact]
    public void EveryWidgetTheMigrationCanEmitResolvesToAManifest()
    {
        var registry = RegisterAsStartupDoes();

        foreach (var widgetId in MigratableWidgetIds)
        {
            var descriptor = registry.GetDescriptor(widgetId);
            Assert.NotNull(descriptor);
            Assert.NotEmpty(descriptor.Manifest.SupportedSizes);
        }
    }

    [Fact]
    public void AConfigurableWidgetBringsTheDefaultSettingsTheMigrationSeeds()
    {
        var manifest = RegisterAsStartupDoes().GetDescriptor("mnemo.recent-notes")!.Manifest;

        Assert.NotEmpty(manifest.Settings);
        var defaults = manifest.CreateDefaultSettings();
        Assert.Equal(manifest.Settings.Count, defaults.Count);
        Assert.All(manifest.Settings, schema => Assert.Equal(schema.DefaultValue, defaults[schema.Key]));
    }

    private static WidgetRegistry RegisterAsStartupDoes()
    {
        var registry = new WidgetRegistry();
        var modules = HostComposition.DiscoverModules(out var failures);

        Assert.Empty(failures);

        using var services = new ServiceCollection().BuildServiceProvider();
        HostComposition.RegisterModuleWidgets(modules, registry, services);

        return registry;
    }
}
