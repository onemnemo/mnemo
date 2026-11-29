namespace Mnemo.Core.Models.Keybinds;

public sealed class KeybindBindingEntry
{
    public KeybindBindingKind Kind { get; init; }
    public LogicalChord? Chord { get; init; }
    public IReadOnlyList<LogicalChord>? SequenceSteps { get; init; }
}
