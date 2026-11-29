namespace Mnemo.Core.Models.Mindmap;

/// <summary>Documents store these strings and never raw hex.</summary>
public static class MindmapStyleTokens
{
    public const string Accent = "accent";

    public const string OnAccent = "onAccent";

    public const string Solid = "solid";

    public const string OnSolid = "onSolid";

    public const string Surface = "surface";

    public const string SurfaceAlt = "surfaceAlt";

    public const string TextPrimary = "textPrimary";

    public const string TextMuted = "textMuted";

    public const string Stroke = "stroke";

    public const int PaletteSize = 8;

    public static string Palette(int index) => $"palette.{index}";
}
