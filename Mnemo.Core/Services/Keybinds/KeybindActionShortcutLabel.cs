using System.Linq;

namespace Mnemo.Core.Services.Keybinds;

/// <summary>Uses the merged keymap and user overrides apply.</summary>
public static class KeybindActionShortcutLabel
{
    public static string ForAction(IKeyMap keyMap, string actionId)
    {
        var def = keyMap.GetAllStaticDefinitionsMerged()
            .FirstOrDefault(d => string.Equals(d.ActionId, actionId, StringComparison.Ordinal));
        if (def is not { Enabled: true } || def.Bindings.Count == 0)
            return "—";
        return string.Join(" · ", def.Bindings.Select(KeybindGestureDisplayFormatter.FormatBindingEntry));
    }
}
