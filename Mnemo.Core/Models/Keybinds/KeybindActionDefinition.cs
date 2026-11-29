namespace Mnemo.Core.Models.Keybinds;

/// <summary>Registered action with one or more chord/sequence alternatives.</summary>
public sealed class KeybindActionDefinition
{
    public required string ActionId { get; init; }
    public required string Namespace { get; init; }
    public KeybindScope Scope { get; init; }
    public bool SuppressesGlobalsInContext { get; init; }

    /// <summary>A global action still matches while the text-capture depth is above zero.</summary>
    public bool AllowedDuringTextCapture { get; init; }
    public IReadOnlyList<KeybindBindingEntry> Bindings { get; init; } = Array.Empty<KeybindBindingEntry>();
    public IReadOnlyList<string> ObsoleteIds { get; init; } = Array.Empty<string>();
    /// <summary>Disabled bindings are ignored for matching but still listed in the UI.</summary>
    public bool Enabled { get; init; } = true;

    /// <summary>Handlers decide what counts as open.</summary>
    public bool ToggleOnRepeat { get; init; }

    public string? Module { get; init; }

    /// <summary>Falls back to ActionId when unset.</summary>
    public string? DisplayLabelKey { get; init; }

    public string? DisplayDescriptionKey { get; init; }

    public string? DisplayCategoryKey { get; init; }

    /// <summary>Set only by the merge.</summary>
    public bool IsOverridden { get; init; }
}
