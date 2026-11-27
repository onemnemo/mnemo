namespace Mnemo.Infrastructure.Modules.Core;

/// <summary>Local rich-text editor chords (namespace <c>editor</c> for notes/flashcards routes).</summary>
internal static class EditorKeybindManifest
{
    public const string Namespace = "editor";

    public readonly record struct ChordEntry(
        string ActionId,
        string Gesture,
        string? DescriptionKey,
        string DisplayCategoryKey = "category.formatting");

    public static readonly ChordEntry[] Chords =
    [
        new("editor.bold", "Primary+B", null),
        new("editor.italic", "Primary+I", null),
        new("editor.underline", "Primary+U", null),
        new("editor.strikethrough", "Primary+Shift+S", null),
        new("editor.highlight", "Primary+Shift+H", null),
        // No desktop chord to match; the web editor gives inline code the one the
        // editors people arrive from use, and it is listed here so it can be moved.
        new("editor.code", "Primary+E", null),
        new("editor.link", "Primary+Shift+L", null),
        new("editor.equation", "Primary+Shift+E", null),
        new("editor.symbols.picker", "Primary+Shift+D8", "editor.symbols.picker.description"),
        new("editor.subscript", "Primary+OemComma", null),
        new("editor.superscript", "Primary+OemPeriod", null),
        new("editor.clearMarks", "Primary+OemPipe", null),
        new("editor.clipboard.copy", "Primary+C", "editor.clipboard.copy.description", "category.clipboard"),
        new("editor.clipboard.cut", "Primary+X", "editor.clipboard.cut.description", "category.clipboard"),
        new("editor.clipboard.paste", "Primary+V", "editor.clipboard.paste.description", "category.clipboard"),
        new("editor.block.select", "Escape", "editor.block.select.description", "category.blocks"),
        new("editor.block.extendUp", "Shift+Up", "editor.block.extendUp.description", "category.blocks"),
        new("editor.block.extendDown", "Shift+Down", "editor.block.extendDown.description", "category.blocks"),
        new("editor.block.moveUp", "Primary+Shift+Up", "editor.block.moveUp.description", "category.blocks"),
        new("editor.block.moveDown", "Primary+Shift+Down", "editor.block.moveDown.description", "category.blocks"),
        new("editor.block.duplicate", "Primary+D", "editor.block.duplicate.description", "category.blocks"),
    ];
}
