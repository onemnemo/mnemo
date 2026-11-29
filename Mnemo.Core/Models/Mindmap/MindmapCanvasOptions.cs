namespace Mnemo.Core.Models.Mindmap;

public enum CanvasBackground
{
    Dots,
    Grid,
    Plain,
}

public sealed record MindmapCanvasOptions
{
    public CanvasBackground Background { get; init; } = CanvasBackground.Dots;

    /// <summary>Null uses the module default.</summary>
    public string? DefaultTemplateId { get; init; }

    /// <remarks>Stored on the document. An editor copy would reset on navigation and sit outside undo.</remarks>
    public EdgeStyle? EdgeDefaults { get; init; }
}
