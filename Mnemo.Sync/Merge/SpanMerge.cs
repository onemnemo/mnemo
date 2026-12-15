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
                var localFirst = localVsRemote < 0
                    || (localVsRemote == 0 && string.CompareOrdinal(Joined(localChunk), Joined(remoteChunk)) <= 0);
                merged.AddRange(localFirst ? localChunk : remoteChunk);
                merged.AddRange(localFirst ? remoteChunk : localChunk);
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
    private static IEnumerable<string> Tokens(string text)
    {
        var word = new StringBuilder();
        foreach (var rune in text.EnumerateRunes())
        {
            if (Rune.IsLetterOrDigit(rune))
            {
                word.Append(rune.ToString());
                continue;
            }
            if (word.Length > 0)
            {
                yield return word.ToString();
                word.Clear();
            }
            yield return rune.ToString();
        }
        if (word.Length > 0)
            yield return word.ToString();
    }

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
}
