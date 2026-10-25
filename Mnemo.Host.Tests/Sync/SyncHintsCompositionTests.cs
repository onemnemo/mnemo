using System.Reflection;
using Microsoft.Extensions.DependencyInjection;
using Mnemo.Core.Services.Sync;
using Mnemo.Host.Composition;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Services.Mindmap.Persistence;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Services.Sync.Engine;

namespace Mnemo.Host.Tests.Sync;

public sealed class SyncHintsCompositionTests
{
    [Fact]
    public async Task EveryHintingStoreGetsTheOneSharedCollector()
    {
        var modules = HostComposition.DiscoverModules(out var failures);
        Assert.Empty(failures);
        var services = new ServiceCollection();
        HostComposition.AddMnemoBackend(services, modules);
        await using var provider = services.BuildServiceProvider();

        var hints = provider.GetRequiredService<SyncHints>();
        Assert.Same(hints, provider.GetRequiredService<ISyncChangeHints>());

        // Read off the field rather than by writing, so the check never touches a profile database.
        object[] stores =
        {
            provider.GetRequiredService<NoteCommitStore>(),
            provider.GetRequiredService<IFlashcardStore>(),
            provider.GetRequiredService<IMindmapStore>(),
        };
        foreach (var store in stores)
        {
            var field = store.GetType().GetField("_hints", BindingFlags.Instance | BindingFlags.NonPublic);
            Assert.True(field is not null, $"{store.GetType().Name} has no hints field.");
            Assert.Same(hints, field!.GetValue(store));
        }
    }
}
