using Mnemo.Core.Models.Keybinds;
using Mnemo.Core.Services.Keybinds;

namespace Mnemo.Host.Contracts;

/// <summary>
/// Bindings travel as canonical chord strings that the browser parses.
/// Disabled actions stay listed so the manager can show an inactive row.
/// </summary>
public sealed record KeybindDto(
    string ActionId,
    string Namespace,
    string Scope,
    string? Module,
    bool Enabled,
    bool AllowedDuringTextCapture,
    bool ToggleOnRepeat,
    string? LabelKey,
    string? DescriptionKey,
    string? CategoryKey,
    IReadOnlyList<KeybindBindingDto> Bindings,
    bool IsOverridden)
{
    public static KeybindDto FromDefinition(KeybindActionDefinition def) => new(
        def.ActionId,
        def.Namespace,
        def.Scope.ToString(),
        def.Module,
        def.Enabled,
        def.AllowedDuringTextCapture,
        def.ToggleOnRepeat,
        def.DisplayLabelKey,
        def.DisplayDescriptionKey,
        def.DisplayCategoryKey,
        def.Bindings.Select(KeybindBindingDto.FromEntry).ToList(),
        def.IsOverridden);
}

public sealed record KeybindBindingDto(string Kind, string? Chord, IReadOnlyList<string>? Sequence)
{
    public static KeybindBindingDto FromEntry(KeybindBindingEntry entry) => new(
        entry.Kind.ToString(),
        entry.Chord is { } chord ? CanonicalKeyGestureCodec.ToCanonicalString(chord) : null,
        entry.SequenceSteps?.Select(CanonicalKeyGestureCodec.ToCanonicalString).ToList());
}
