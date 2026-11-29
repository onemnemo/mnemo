namespace Mnemo.Core.Formatting;

public enum InlineFormatKind
{
    Bold,
    Italic,
    Underline,
    Strikethrough,
    Highlight,
    BackgroundColor,
    ForegroundColor,
    Code,
    Subscript,
    Superscript,
    /// <summary>Pass the URL as the color argument. Pass null to remove the link.</summary>
    Link,
    /// <summary>Pass the LaTeX source as the color argument. Pass null to remove the equation.</summary>
    Equation
}
