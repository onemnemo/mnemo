using System;
using System.Collections.Generic;
using System.IO;
using System.Text.RegularExpressions;
using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Infrastructure.Services.Flashcards.Persistence;

/// <remarks>Tokens beyond <see cref="MaxAttachmentsPerSide"/> per side stay inline and are warned about.</remarks>
public static class FlashcardImageTokenConverter
{
    /// <summary>Must match <c>IFlashcardCardService.MaxAttachmentsPerSide</c>.</summary>
    public const int MaxAttachmentsPerSide = 3;

    /// <summary>
    /// The path may hold one level of balanced brackets. A directory such as <c>alice (2)</c> is read whole.
    /// </summary>
    private static readonly Regex ImageTokenPattern = new(
        @"!\[(?<alt>[^\]]*)\]\((?<path>(?:[^()]|\([^()]*\))+)\)(?:\{align=(?<align>left|center|right)\})?",
        RegexOptions.Compiled | RegexOptions.CultureInvariant | RegexOptions.IgnoreCase);

    private static readonly Regex ExcessBlankLinesPattern = new(@"(?:[ \t]*\r?\n){3,}", RegexOptions.Compiled);

    public static FlashcardImageTokenConversionResult Convert(string? cardId, string? front, string? back)
    {
        var warnings = new List<FlashcardImageTokenWarning>();
        var attachments = new List<FlashcardAttachment>();

        var cleanFront = ConvertSide(cardId, front ?? string.Empty, FlashcardAttachment.FrontSide, attachments, warnings);
        var cleanBack = ConvertSide(cardId, back ?? string.Empty, FlashcardAttachment.BackSide, attachments, warnings);

        return new FlashcardImageTokenConversionResult(cleanFront, cleanBack, attachments, warnings);
    }

    public static string StripTokensForFiles(string? text, IReadOnlySet<string> fileNames)
    {
        if (string.IsNullOrEmpty(text) || !ImageTokenPattern.IsMatch(text))
            return text ?? string.Empty;

        var removedAny = false;
        var stripped = ImageTokenPattern.Replace(text, match =>
        {
            var path = match.Groups["path"].Value.Trim();
            var carriesDirectory = path.Contains('/', StringComparison.Ordinal) || path.Contains('\\', StringComparison.Ordinal);
            if (!carriesDirectory && !fileNames.Contains(Path.GetFileName(path.Replace('\\', '/'))))
                return match.Value;

            removedAny = true;
            return string.Empty;
        });

        return removedAny ? CollapseBlankLines(stripped) : text;
    }

    private static string ConvertSide(
        string? cardId,
        string text,
        string side,
        List<FlashcardAttachment> attachments,
        List<FlashcardImageTokenWarning> warnings)
    {
        if (string.IsNullOrEmpty(text) || !ImageTokenPattern.IsMatch(text))
            return text;

        var convertedOnSide = 0;
        var result = ImageTokenPattern.Replace(text, match =>
        {
            var path = match.Groups["path"].Value.Trim();
            var alt = match.Groups["alt"].Value;

            if (convertedOnSide >= MaxAttachmentsPerSide)
            {
                warnings.Add(new FlashcardImageTokenWarning(
                    cardId, side, path,
                    $"Card '{cardId}' side '{side}' already has {MaxAttachmentsPerSide} attachments; leaving extra image token inline: '{path}'."));
                return match.Value;
            }

            FileInfo fileInfo;
            try
            {
                fileInfo = new FileInfo(path);
            }
            catch (Exception ex) when (ex is ArgumentException or PathTooLongException or NotSupportedException)
            {
                warnings.Add(new FlashcardImageTokenWarning(
                    cardId, side, path,
                    $"Card '{cardId}' side '{side}' has an unresolvable image path; leaving token inline: '{path}'."));
                return match.Value;
            }

            if (!fileInfo.Exists)
            {
                warnings.Add(new FlashcardImageTokenWarning(
                    cardId, side, path,
                    $"Card '{cardId}' side '{side}' references a missing image file; leaving token inline: '{path}'."));
                return match.Value;
            }

            convertedOnSide++;
            attachments.Add(new FlashcardAttachment(
                Id: Guid.NewGuid().ToString("N"),
                Side: side,
                FilePath: fileInfo.FullName,
                DisplayName: fileInfo.Name,
                SizeBytes: fileInfo.Length,
                Caption: string.IsNullOrWhiteSpace(alt) ? null : alt));

            return string.Empty;
        });

        return CollapseBlankLines(result);
    }

    private static string CollapseBlankLines(string text)
    {
        var collapsed = ExcessBlankLinesPattern.Replace(text, "\n\n");
        var lines = collapsed.Split('\n');

        var start = 0;
        while (start < lines.Length && string.IsNullOrWhiteSpace(lines[start]))
            start++;
        var end = lines.Length - 1;
        while (end >= start && string.IsNullOrWhiteSpace(lines[end]))
            end--;

        return start > end ? string.Empty : string.Join('\n', lines[start..(end + 1)]);
    }
}

public sealed record FlashcardImageTokenConversionResult(
    string CleanFront,
    string CleanBack,
    IReadOnlyList<FlashcardAttachment> Attachments,
    IReadOnlyList<FlashcardImageTokenWarning> Warnings);

public sealed record FlashcardImageTokenWarning(string? CardId, string Side, string Path, string Message);
