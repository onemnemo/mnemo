using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Tests.Widgets;

namespace Mnemo.Infrastructure.Tests.Services;

public sealed class RetiredAssistantDataCleanupTests
{
    [Fact]
    public async Task RunAsync_RemovesTheRetiredValuesAndKeepsEverythingElse()
    {
        var storage = new InMemoryStorageProvider();
        foreach (var key in RetiredAssistantDataCleanup.RetiredKeys)
            storage.Seed(key, "\"old\"");
        storage.Seed("App.Language", "\"nb\"");
        storage.Seed("note_n1", "{}");

        await new RetiredAssistantDataCleanup(storage, new TestLogger()).RunAsync();

        Assert.Equal(["App.Language", "note_n1"], storage.Raw.Keys.Order().ToArray());
    }

    [Fact]
    public void RetiredKeys_CoverTheStoredKeysChatHistoryAndSettingRows()
    {
        Assert.Contains("AI.OpenRouter.ApiKey", RetiredAssistantDataCleanup.RetiredKeys);
        Assert.Contains("AI.WebSearch.BraveApiKey", RetiredAssistantDataCleanup.RetiredKeys);
        Assert.Contains("chat_module_history", RetiredAssistantDataCleanup.RetiredKeys);
        Assert.Contains("Chat.StreamingReveal", RetiredAssistantDataCleanup.RetiredKeys);
    }

    [Fact]
    public async Task RunAsync_IsSafeToRepeat()
    {
        var storage = new InMemoryStorageProvider();
        storage.Seed("AI.EnableAssistant", "true");
        var cleanup = new RetiredAssistantDataCleanup(storage, new TestLogger());

        await cleanup.RunAsync();
        await cleanup.RunAsync();

        Assert.Empty(storage.Raw);
    }
}
