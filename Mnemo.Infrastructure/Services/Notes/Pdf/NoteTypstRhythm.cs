using System.Text;

namespace Mnemo.Infrastructure.Services.Notes.Pdf;

/// <summary>CSS centres glyphs in a line box while Typst measures from cap height. Slack moves into spacing.</summary>
internal static class NoteTypstRhythm
{
    // Geist metrics in em. The cap height is where Typst puts the top of a line.
    private const double Ascender = 1.005;
    private const double Descender = 0.295;
    private const double CapHeight = 0.71;

    private const double BodyLineHeight = 1.65;
    private const double BlockGap = 6.0 / 16.0;

    private const double AsideMargin = 10.0 / 16.0;
    private const double QuotePaddingY = 2.0 / 16.0;
    private const double QuotePaddingLeft = 16.0 / 16.0;
    private const double CalloutPaddingY = 12.0 / 16.0;
    private const double CalloutPaddingX = 16.0 / 16.0;

    private sealed record HeadingScale(
        int Level,
        double Size,
        double LineHeight,
        int Weight,
        double Tracking,
        double MarginTop,
        double MarginBottom);

    // Values are px over a 16px body.
    private static readonly HeadingScale[] Headings =
    [
        new(1, 1.75, 1.25, 700, -0.02, 32.0 / 16.0, 4.0 / 16.0),
        new(2, 1.375, 1.3, 600, -0.015, 28.0 / 16.0, 2.0 / 16.0),
        new(3, 1.125, 1.35, 600, -0.01, 20.0 / 16.0, 2.0 / 16.0),
        new(4, 1.0, 1.4, 600, 0, 16.0 / 16.0, 2.0 / 16.0)
    ];

    /// <summary>Headings are styled at absolute sizes because a show rule's em would be the heading's own.</summary>
    public static void AppendPreamble(StringBuilder sb, float baseFontSizePt)
    {
        var spacing = NoteTypstDocumentComposer.Pt(BlockSpacing * baseFontSizePt);
        sb.Append("#set par(leading: ").Append(Em(BodyLeading)).Append(", spacing: ").Append(spacing).Append(")\n");
        sb.Append("#set block(spacing: ").Append(spacing).Append(")\n");

        sb.Append("#show heading: set strong(delta: 0)\n");

        foreach (var heading in Headings)
        {
            var selector = $"#show heading.where(level: {heading.Level}): ";

            sb.Append(selector).Append("set text(size: ").Append(NoteTypstDocumentComposer.Pt(heading.Size * baseFontSizePt))
              .Append(", weight: ").Append(heading.Weight);
            if (heading.Tracking != 0)
                sb.Append(", tracking: ").Append(Em(heading.Tracking));
            sb.Append(")\n");

            sb.Append(selector).Append("set par(leading: ").Append(Em(heading.LineHeight - CapHeight)).Append(")\n");

            sb.Append(selector).Append("set block(above: ").Append(NoteTypstDocumentComposer.Pt(SpaceAbove(heading) * baseFontSizePt))
              .Append(", below: ").Append(NoteTypstDocumentComposer.Pt(SpaceBelow(heading) * baseFontSizePt)).Append(")\n");
        }
    }

    public static string QuoteArguments(float baseFontSizePt) =>
        AsideArguments(baseFontSizePt, QuotePaddingY, "left: " + Pt(QuotePaddingLeft * baseFontSizePt));

    public static string CalloutArguments(float baseFontSizePt) =>
        AsideArguments(baseFontSizePt, CalloutPaddingY, "x: " + Pt(CalloutPaddingX * baseFontSizePt));

    private static string AsideArguments(float baseFontSizePt, double paddingY, string horizontalInset)
    {
        var above = Pt((SlackBelow(BodyLineHeight) + AsideMargin) * baseFontSizePt);
        var below = Pt((AsideMargin + SlackAbove(BodyLineHeight)) * baseFontSizePt);
        var top = Pt((paddingY + SlackAbove(BodyLineHeight)) * baseFontSizePt);
        var bottom = Pt((paddingY + SlackBelow(BodyLineHeight)) * baseFontSizePt);
        return $"above: {above}, below: {below}, inset: (top: {top}, bottom: {bottom}, {horizontalInset})";
    }

    /// <summary>Measured from a baseline to the next cap height.</summary>
    internal static double BodyLeading => BodyLineHeight - CapHeight;

    internal static double BlockSpacing => SlackBelow(BodyLineHeight) + BlockGap + SlackAbove(BodyLineHeight);

    // Unit is em of the body measured from baseline to cap height.
    private static double SpaceAbove(HeadingScale h) => SlackBelow(BodyLineHeight) + h.MarginTop + h.Size * SlackAbove(h.LineHeight);
    private static double SpaceBelow(HeadingScale h) => h.Size * SlackBelow(h.LineHeight) + h.MarginBottom + SlackAbove(BodyLineHeight);

    // Half of what the line height adds to the content area on each side.
    private static double SlackAbove(double lineHeight) => (lineHeight + Ascender - Descender) / 2 - CapHeight;
    private static double SlackBelow(double lineHeight) => (lineHeight + Descender - Ascender) / 2;

    private static string Em(double value) => NoteTypstDocumentComposer.Num(value) + "em";

    private static string Pt(double value) => NoteTypstDocumentComposer.Pt(value);
}
