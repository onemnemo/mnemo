using System;
using System.Buffers;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Threading;

namespace Mnemo.Infrastructure.Modules.Proofing;

/// <summary>A half-open range of UTF-16 code units.</summary>
public readonly record struct ProofingToken(int Start, int End)
{
    public int Length => End - Start;
}

/// <summary>Offsets are UTF-16 code units so they match JavaScript indices without conversion.</summary>
public static class ProofingTokenizer
{
    /// <summary>No bundled dictionary entry comes close to this so longer runs are glued text.</summary>
    public const int MaxWordLength = 100;

    // Checking each code unit costs more than the work between checks.
    private const int CancellationCheckInterval = 4096;

    /// <exception cref="OperationCanceledException"><paramref name="ct"/> was cancelled.</exception>
    public static IReadOnlyList<ProofingToken> Tokenize(string text, CancellationToken ct = default)
    {
        if (string.IsNullOrEmpty(text))
            return [];

        var tokens = new List<ProofingToken>();
        var skips = FindAddressSpans(text, ct);

        // Rescanning the spans per token would be quadratic so one forward cursor answers every overlap.
        var skip = 0;
        var nextCheck = CancellationCheckInterval;

        var i = 0;
        while (i < text.Length)
        {
            if (i >= nextCheck)
            {
                ct.ThrowIfCancellationRequested();
                nextCheck = i + CancellationCheckInterval;
            }

            if (!TryDecode(text, i, out var rune, out var consumed) || !IsWordish(rune))
            {
                i += consumed;
                continue;
            }

            var start = i;
            var hasDigit = false;
            var letters = 0;
            var j = i;

            while (j < text.Length)
            {
                if (!TryDecode(text, j, out var current, out var step))
                    break;

                if (IsWordish(current))
                {
                    if (Rune.IsDigit(current))
                        hasDigit = true;
                    else if (Rune.IsLetter(current))
                        letters++;
                    j += step;
                    continue;
                }

                // Requiring a word character after a connector keeps a trailing apostrophe out of the word.
                if (IsConnector(current)
                    && TryDecode(text, j + step, out var next, out _)
                    && IsWordish(next))
                {
                    j += step;
                    continue;
                }

                break;
            }

            i = j;

            if (hasDigit || letters < 2 || j - start > MaxWordLength)
                continue;

            while (skip < skips.Count && skips[skip].End <= start)
                skip++;

            if (skip < skips.Count && skips[skip].Start < j)
                continue;

            tokens.Add(new ProofingToken(start, j));
        }

        return tokens;
    }

    /// <summary>Only a word that tokenizes to one whole token can be stored or it would never be checked.</summary>
    public static bool IsCheckableWord(string? word)
    {
        var trimmed = (word ?? string.Empty).Trim();
        if (trimmed.Length == 0)
            return false;

        var tokens = Tokenize(trimmed);
        return tokens.Count == 1 && tokens[0].Start == 0 && tokens[0].End == trimmed.Length;
    }

    private static bool TryDecode(string text, int index, out Rune rune, out int consumed)
    {
        if (index >= text.Length)
        {
            rune = default;
            consumed = 1;
            return false;
        }

        var status = Rune.DecodeFromUtf16(text.AsSpan(index), out rune, out consumed);
        if (status == OperationStatus.Done)
            return true;

        // Step over one code unit so the walk always makes progress.
        consumed = Math.Max(1, consumed);
        return false;
    }

    private static bool IsWordish(Rune rune)
    {
        if (Rune.IsLetter(rune) || Rune.IsDigit(rune))
            return true;

        return Rune.GetUnicodeCategory(rune)
            is UnicodeCategory.NonSpacingMark
            or UnicodeCategory.SpacingCombiningMark
            or UnicodeCategory.EnclosingMark;
    }

    private static bool IsConnector(Rune rune) =>
        rune.Value is '\'' or '’' or '-';

    /// <summary>Checking the pieces of an address would flag real words such as github or com.</summary>
    private static List<ProofingToken> FindAddressSpans(string text, CancellationToken ct)
    {
        var spans = new List<ProofingToken>();
        var nextCheck = CancellationCheckInterval;
        var i = 0;
        while (i < text.Length)
        {
            if (i >= nextCheck)
            {
                ct.ThrowIfCancellationRequested();
                nextCheck = i + CancellationCheckInterval;
            }

            while (i < text.Length && char.IsWhiteSpace(text[i]))
                i++;
            if (i >= text.Length)
                break;

            var start = i;
            while (i < text.Length && !char.IsWhiteSpace(text[i]))
                i++;

            var run = text.AsSpan(start, i - start);
            if (run.Contains("://", StringComparison.Ordinal)
                || run.Contains('@')
                || run.StartsWith("www.", StringComparison.OrdinalIgnoreCase))
            {
                spans.Add(new ProofingToken(start, i));
            }
        }

        return spans;
    }
}
