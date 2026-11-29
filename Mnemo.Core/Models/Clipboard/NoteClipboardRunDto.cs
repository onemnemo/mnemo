namespace Mnemo.Core.Models.Clipboard;

public sealed class NoteClipboardRunDto
{
    public string Text { get; set; } = string.Empty;
    public bool Bold { get; set; }
    public bool Italic { get; set; }
    public bool Underline { get; set; }
    public bool Strikethrough { get; set; }
    public bool Code { get; set; }
    public bool Highlight { get; set; }
    public string? BackgroundColor { get; set; }
    public string? ForegroundColor { get; set; }
    public bool Subscript { get; set; }
    public bool Superscript { get; set; }
    public string? EquationLatex { get; set; }
    public int? FractionNumerator { get; set; }
    public int? FractionDenominator { get; set; }
}
