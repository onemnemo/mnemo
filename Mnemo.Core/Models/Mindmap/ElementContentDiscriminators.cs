namespace Mnemo.Core.Models.Mindmap;

/// <summary>Values are persisted. Never rename one. Add a new kind instead.</summary>
public static class ElementContentDiscriminators
{
    public const string Text = "text";
    public const string Image = "image";
    public const string Link = "link";
    public const string Flashcard = "flashcard";
    public const string Note = "note";
    public const string Task = "task";
    public const string Code = "code";
    public const string Math = "math";

    public const string Shape = "shape";
    public const string FreeText = "freeText";
    public const string CanvasImage = "canvasImage";
    public const string Frame = "frame";
}
