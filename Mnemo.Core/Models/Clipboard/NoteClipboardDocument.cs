namespace Mnemo.Core.Models.Clipboard;

public sealed class NoteClipboardDocument
{
    public int SchemaVersion { get; set; } = 1;
    public List<NoteClipboardBlockDto> Blocks { get; set; } = [];
}
