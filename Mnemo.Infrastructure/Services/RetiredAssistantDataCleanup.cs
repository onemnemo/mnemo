using System;
using System.Threading.Tasks;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services;

/// <summary>
/// Deletes the stored values the removed assistant left behind: its settings, its stored keys and its chat history.
/// </summary>
public sealed class RetiredAssistantDataCleanup
{
    internal static readonly string[] RetiredKeys =
    [
        "AI.EnableAssistant",
        "AI.Provider.Mode",
        "AI.OpenRouter.ApiKey",
        "AI.OpenRouter.AssistantModel",
        "AI.OpenRouter.UtilityModel",
        "AI.AgentMode",
        "AI.WebSearch.Enabled",
        "AI.WebSearch.Provider",
        "AI.WebSearch.SearxngUrl",
        "AI.WebSearch.BraveApiKey",
        "Chat.StreamingReveal",
        "AI.GpuAcceleration",
        "AI.LlamaCpp.ServerPath",
        "AI.SmartUnitGeneration",
        "Chat.TypingPause.PauseToSendSamplesMs",
        "Chat.UseThinking",
        "chat_module_history",
    ];

    private readonly IStorageProvider _storage;
    private readonly ILoggerService _logger;

    public RetiredAssistantDataCleanup(IStorageProvider storage, ILoggerService logger)
    {
        _storage = storage;
        _logger = logger;
    }

    /// <summary>Safe to run on every start. A key that is already gone is skipped by the delete.</summary>
    public async Task RunAsync()
    {
        foreach (var key in RetiredKeys)
        {
            var result = await _storage.DeleteAsync(key).ConfigureAwait(false);
            if (!result.IsSuccess)
                _logger.Warning("Mnemo.Host", $"Could not remove the retired stored value {key}.");
        }
    }
}
