using System.Text;
using System.Text.Json.Nodes;

namespace Mnemo.Sync.Merge;

/// <summary>
/// Three-way merge of a run of inline spans, word by word. Each word and each other character is one unit with its
/// style. An equation or a fraction is one unit too. Edits to different parts both apply. Two inserts at the same
/// spot are both kept with the older stamp first. Two different edits of the same words cannot merge. The caller then
/// keeps both copies of the block.
/// </summary>
internal static class SpanMerge
{
    // Above this size the alignment table costs more than the merge is worth. The caller then keeps both copies of
    // the block.
    private const long MaxTableCells = 4_000_000;

    private readonly record struct Unit(string Key, string? Text, JsonNode? Style, JsonNode? Atom);

    public static JsonArray? TryMerge(JsonArray baseSpans, JsonArray localSpans, JsonArray remoteSpans, int localVsRemote)
    {
        var b = Units(baseSpans);
        var l = Units(localSpans);
        var r = Units(remoteSpans);
        if (b is null || l is null || r is null)
            return null;

        var toLocal = Match(b, l);
        var toRemote = Match(b, r);
        if (toLocal is null || toRemote is null)
            return null;

        var merged = new List<Unit>(Math.Max(l.Count, r.Count));
        int i = 0, j = 0, k = 0;
        while (i < b.Count || j < l.Count || k < r.Count)
        {
            if (i < b.Count && toLocal[i] == j && toRemote[i] == k)
            {
                merged.Add(b[i]);
                i++;
                j++;
                k++;
                continue;
            }

            // The next base unit both sides kept closes this changed stretch.
            var p = i;
            while (p < b.Count && (toLocal[p] < 0 || toRemote[p] < 0))
                p++;
            var lEnd = p < b.Count ? toLocal[p] : l.Count;
            var rEnd = p < b.Count ? toRemote[p] : r.Count;

            var baseChunk = b.GetRange(i, p - i);
            var localChunk = l.GetRange(j, lEnd - j);
            var remoteChunk = r.GetRange(k, rEnd - k);

            if (SameKeys(localChunk, baseChunk))
                merged.AddRange(remoteChunk);
            else if (SameKeys(remoteChunk, baseChunk) || SameKeys(localChunk, remoteChunk))
                merged.AddRange(localChunk);
            else if (baseChunk.Count == 0)
            {
                // When one insert starts or ends with all of the other the shorter one was seen and typed on. It is
                // kept once. Two inserts that only share some words were typed apart and are both kept whole.
                var head = 0;
                while (head < localChunk.Count && head < remoteChunk.Count && localChunk[head].Key == remoteChunk[head].Key)
                    head++;
                var tail = 0;
                while (tail < localChunk.Count - head && tail < remoteChunk.Count - head
                    && localChunk[^(tail + 1)].Key == remoteChunk[^(tail + 1)].Key)
                    tail++;
                if (localChunk.Count - head - tail > 0 && remoteChunk.Count - head - tail > 0)
                {
                    head = 0;
                    tail = 0;
                }
                var localMiddle = localChunk.GetRange(head, localChunk.Count - head - tail);
                var remoteMiddle = remoteChunk.GetRange(head, remoteChunk.Count - head - tail);
                if (localMiddle.Count > 0 && remoteMiddle.Count > 0 && (HasNoSpaceText(localMiddle) || HasNoSpaceText(remoteMiddle)))
                    return null;
                var localFirst = localVsRemote < 0
                    || (localVsRemote == 0 && string.CompareOrdinal(Joined(localMiddle), Joined(remoteMiddle)) <= 0);
                merged.AddRange(localChunk.GetRange(0, head));
                merged.AddRange(localFirst ? localMiddle : remoteMiddle);
                merged.AddRange(localFirst ? remoteMiddle : localMiddle);
                merged.AddRange(localChunk.GetRange(localChunk.Count - tail, tail));
            }
            else
                return null;

            i = p;
            j = lEnd;
            k = rEnd;
        }
        return Rebuild(merged);
    }

    private static List<Unit>? Units(JsonArray spans)
    {
        var units = new List<Unit>();
        foreach (var span in spans)
        {
            if (span is not JsonObject obj)
                return null;
            var kind = obj["kind"]?.GetValue<string>();
            if (kind == "text" && obj["text"] is JsonValue textValue && textValue.TryGetValue<string>(out var text))
            {
                var style = obj["style"];
                var styleKey = JsonMerge.Canonical(style);
                foreach (var token in Tokens(text))
                    units.Add(new Unit("t" + token + "\u0000" + styleKey, token, style, null));
            }
            else
            {
                units.Add(new Unit("a" + JsonMerge.Canonical(obj), null, null, obj));
            }
        }
        return units;
    }

    // A word is one unit. Otherwise a word that both sides rewrote could line up on a few letters it happens to
    // share.
    // Chinese, Japanese and Thai are written without spaces. There each character is a unit and edits in different
    // parts of a sentence still merge.
    // A combining mark, such as a Thai tone mark, stays with the character before it. A merge never moves it to
    // another letter.
    private static List<string> Tokens(string text)
    {
        var tokens = new List<string>();
        var word = new StringBuilder();
        void Flush()
        {
            if (word.Length > 0)
            {
                tokens.Add(word.ToString());
                word.Clear();
            }
        }
        foreach (var rune in text.EnumerateRunes())
        {
            if (IsCombiningMark(rune))
            {
                if (word.Length > 0)
                    word.Append(rune.ToString());
                else if (tokens.Count > 0)
                    tokens[^1] += rune.ToString();
                else
                    tokens.Add(rune.ToString());
                continue;
            }
            if (Rune.IsLetterOrDigit(rune) && !WrittenWithoutSpaces(rune))
            {
                word.Append(rune.ToString());
                continue;
            }
            Flush();
            tokens.Add(rune.ToString());
        }
        Flush();
        return tokens;
    }

    private static bool IsCombiningMark(Rune rune) => Rune.GetUnicodeCategory(rune) is
        System.Globalization.UnicodeCategory.NonSpacingMark
        or System.Globalization.UnicodeCategory.SpacingCombiningMark
        or System.Globalization.UnicodeCategory.EnclosingMark;

    // Two inserts at one spot are joined one after the other. Without spaces between words they would run together
    // into a new word. Both copies of the block are kept instead.
    private static bool HasNoSpaceText(List<Unit> units) =>
        units.Any(u => u.Text is { Length: > 0 } t && Rune.DecodeFromUtf16(t, out var first, out _) == System.Buffers.OperationStatus.Done && WrittenWithoutSpaces(first));

    /// <summary>
    /// For each base unit the index of the unit it lines up with on the other side, or -1. The indexes only increase
    /// because they come from a longest common subsequence.
    /// </summary>
    private static int[]? Match(List<Unit> a, List<Unit> b)
    {
        var map = new int[a.Count];
        Array.Fill(map, -1);

        var prefix = 0;
        while (prefix < a.Count && prefix < b.Count && a[prefix].Key == b[prefix].Key)
        {
            map[prefix] = prefix;
            prefix++;
        }
        var suffix = 0;
        while (suffix < a.Count - prefix && suffix < b.Count - prefix
            && a[a.Count - 1 - suffix].Key == b[b.Count - 1 - suffix].Key)
        {
            map[a.Count - 1 - suffix] = b.Count - 1 - suffix;
            suffix++;
        }

        var n = a.Count - prefix - suffix;
        var m = b.Count - prefix - suffix;
        if (n == 0 || m == 0)
            return map;
        if ((long)(n + 1) * (m + 1) > MaxTableCells)
            return null;

        // lengths[x, y] is the common subsequence length of a[prefix + x..] and b[prefix + y..].
        var lengths = new int[n + 1, m + 1];
        for (var x = n - 1; x >= 0; x--)
        {
            for (var y = m - 1; y >= 0; y--)
            {
                lengths[x, y] = a[prefix + x].Key == b[prefix + y].Key
                    ? lengths[x + 1, y + 1] + 1
                    : Math.Max(lengths[x + 1, y], lengths[x, y + 1]);
            }
        }
        int xi = 0, yi = 0;
        while (xi < n && yi < m)
        {
            if (a[prefix + xi].Key == b[prefix + yi].Key)
            {
                map[prefix + xi] = prefix + yi;
                xi++;
                yi++;
            }
            else if (lengths[xi + 1, yi] >= lengths[xi, yi + 1])
                xi++;
            else
                yi++;
        }
        return map;
    }

    private static bool SameKeys(List<Unit> a, List<Unit> b)
    {
        if (a.Count != b.Count)
            return false;
        for (var x = 0; x < a.Count; x++)
        {
            if (a[x].Key != b[x].Key)
                return false;
        }
        return true;
    }

    private static string Joined(List<Unit> units)
    {
        var sb = new StringBuilder();
        foreach (var unit in units)
            sb.Append(unit.Key).Append('\u0001');
        return sb.ToString();
    }

    private static JsonArray Rebuild(List<Unit> units)
    {
        var spans = new JsonArray();
        StringBuilder? text = null;
        JsonNode? style = null;
        string? styleKey = null;

        void Flush()
        {
            if (text is null)
                return;
            var span = new JsonObject { ["kind"] = "text", ["text"] = text.ToString() };
            if (style is not null)
                span["style"] = style.DeepClone();
            spans.Add(span);
            text = null;
        }

        foreach (var unit in units)
        {
            if (unit.Atom is not null)
            {
                Flush();
                spans.Add(unit.Atom.DeepClone());
                continue;
            }
            var key = JsonMerge.Canonical(unit.Style);
            if (text is null || key != styleKey)
            {
                Flush();
                text = new StringBuilder();
                style = unit.Style;
                styleKey = key;
            }
            text.Append(unit.Text);
        }
        Flush();
        return spans;
    }

    private static bool WrittenWithoutSpaces(Rune rune) => rune.Value switch
    {
        >= 0x0E00 and <= 0x0EFF => true, // Thai, Lao
        >= 0x0F00 and <= 0x0FFF => true, // Tibetan
        >= 0x1000 and <= 0x109F => true, // Myanmar
        >= 0x1780 and <= 0x17FF => true, // Khmer
        >= 0x19E0 and <= 0x19FF => true, // Khmer symbols
        >= 0xA9E0 and <= 0xA9FF => true, // Myanmar extended B
        >= 0xAA60 and <= 0xAA7F => true, // Myanmar extended A
        >= 0x2E80 and <= 0x2FDF => true, // CJK radicals
        >= 0x3005 and <= 0x3007 => true, // ideographic marks
        >= 0x3040 and <= 0x30FF => true, // Hiragana, Katakana
        >= 0x31F0 and <= 0x31FF => true, // Katakana extension
        >= 0x3400 and <= 0x4DBF => true, // CJK extension A
        >= 0x4E00 and <= 0x9FFF => true, // CJK unified ideographs
        >= 0xF900 and <= 0xFAFF => true, // CJK compatibility ideographs
        >= 0xFF66 and <= 0xFF9F => true, // halfwidth Katakana
        >= 0x20000 and <= 0x323AF => true, // CJK extensions B to H
        _ => false,
    };
}
