using System;

namespace Mnemo.Infrastructure.Services.Notes.Markdown;

/// <summary>A line ends in a break when its trailing backslash run is odd.</summary>
public static class MarkdownHardBreak
{
    public const string Marker = "\\\n";

    public static bool EndsWithMarker(string line)
    {
        var run = 0;
        for (var i = line.Length - 1; i >= 0 && line[i] == '\\'; i--)
            run++;
        return run % 2 == 1;
    }

    public static string ToTags(string markdown) =>
        markdown.Replace(Marker, "<br>", StringComparison.Ordinal);

    /// <summary>CommonMark reads a trailing break as a literal backslash so it is split off first.</summary>
    public static string SplitTrailing(string text, out int breaks)
    {
        breaks = 0;
        while (text.EndsWith('\n') && EndsWithMarker(text[..^1]))
        {
            text = text[..^Marker.Length];
            breaks++;
        }

        return text;
    }
}
