using Microsoft.Extensions.DependencyInjection;
using Mnemo.Core.Services.Search;
using Mnemo.Host.Composition;
using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Services.Search;

namespace Mnemo.Host.Tests.Search;

public sealed class SearchProviderRegistrationTests
{
    [Fact]
    public void TheModuleReplayRegistersTheFlashcardsSearchProvider()
    {
        Assert.Contains(typeof(FlashcardsSearchProvider), RegisteredProviderTypes());
    }

    [Fact]
    public void TheModuleReplayRegistersTheMindmapSearchProvider()
    {
        Assert.Contains(typeof(MindmapSearchProvider), RegisteredProviderTypes());
    }

    private static List<Type?> RegisteredProviderTypes()
    {
        var modules = HostComposition.DiscoverModules(out var failures);
        Assert.Empty(failures);

        var services = new ServiceCollection();
        var registrar = new ServiceRegistrar(services);
        foreach (var module in modules)
            module.ConfigureServices(registrar);

        return services
            .Where(d => d.ServiceType == typeof(ISearchProvider))
            .Select(d => d.ImplementationType)
            .ToList();
    }
}
