namespace Mnemo.Core.Models.Keybinds;

[Flags]
public enum KeybindModifierMask : byte
{
    None = 0,
    Shift = 1,
    Alt = 2,
    Ctrl = 4,
    /// <summary>Command on macOS and Ctrl elsewhere. The UI normalizes to this first.</summary>
    Primary = 8
}
