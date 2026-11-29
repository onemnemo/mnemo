namespace Mnemo.Core.Models.Keybinds;

public sealed class KeybindSuppressionPolicy
{
    public bool SuppressAll { get; init; }
    public IReadOnlyList<string>? OnlyActionIds { get; init; }
    public IReadOnlyList<string>? OnlyNamespaces { get; init; }
}
