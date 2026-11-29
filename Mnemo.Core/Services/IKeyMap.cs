using Mnemo.Core.Models.Keybinds;

namespace Mnemo.Core.Services;

/// <summary>It matches keys only. The UI keybind action router runs the actions.</summary>
public interface IKeyMap
{
    event EventHandler? MergedDefinitionsChanged;

    /// <summary>Does not clear overrides.</summary>
    void ReplaceManifestDefinitions(IReadOnlyList<KeybindActionDefinition> definitions);

    void ReplaceEphemeralDefinitions(IReadOnlyList<KeybindActionDefinition> definitions);

    void SetActiveRoute(string? route, string? activeNamespace);

    void PushSuppression(string scope, KeybindSuppressionPolicy? policy);
    void PopSuppression(string scope);

    /// <summary>Actions with AllowedDuringTextCapture still match while text capture is active.</summary>
    void EnterTextCapture();
    void LeaveTextCapture();

    KeybindTunnelResult ProcessGlobalKeyDown(KeybindPhysicalInput input, DateTime utcNow, SequenceSwallowMode swallowMode);
    KeybindBubbleResult ProcessLocalKeyDown(KeybindPhysicalInput input, DateTime utcNow, SequenceSwallowMode swallowMode);

    void ResetSequences(KeybindSequenceScope scope);
    void OnNavigationChanged();

    IReadOnlyList<KeybindActionDefinition> GetStaticArmedDefinitions();

    IReadOnlyList<KeybindConflict> CheckConflictsStaticArmed();

    /// <summary>Disabled actions stay listed so the UI can show them as inactive.</summary>
    IReadOnlyList<KeybindActionDefinition> GetAllStaticDefinitionsMerged();

    IReadOnlyList<KeybindConflict> CheckConflictsAllStatic();

    Task ReloadOverridesAsync(CancellationToken cancellationToken = default);


    Task ApplyUserOverrideAsync(string actionId, KeybindOverrideDocument? document, CancellationToken cancellationToken = default);

    Task ResetAllOverridesAsync(CancellationToken cancellationToken = default);
}
