using System.Text.RegularExpressions;

namespace Mnemo.Infrastructure.Services.ImportExport.Adapters.Anki;

/// <summary>
/// A small reader for the one thing a note type's CSS does that changes which side a field is on:
/// hiding an element with <c>visibility: hidden</c> or <c>display: none</c>. It understands class,
/// tag and descendant selectors and nothing else, so a rule it cannot read hides nothing. Rules
/// inside an at-rule such as <c>@media</c> are not read. A selector that starts at <c>.card</c> or
/// <c>.nightMode</c> is read as written, which is a plain descendant of those classes and so never
/// matches a template, since a template does not include them.
/// </summary>
internal sealed class AnkiTemplateCss
{
    private static readonly Regex CommentRegex = new(@"/\*[\s\S]*?\*/", RegexOptions.Compiled);
    private static readonly Regex RuleRegex = new(@"(?<selectors>[^{}@]+)\{(?<body>[^{}]*)\}", RegexOptions.Compiled);
    private static readonly Regex TagRegex = new(
        @"<(?<close>/)?(?<name>[a-zA-Z][a-zA-Z0-9]*)(?<attrs>(?:\s+[^<>]*?)?)(?<self>/)?>", RegexOptions.Compiled);
    private static readonly Regex ClassAttributeRegex = new(
        @"\bclass\s*=\s*(?:""(?<v>[^""]*)""|'(?<v>[^']*)')", RegexOptions.Compiled | RegexOptions.IgnoreCase);
    private static readonly Regex MarkerRegex = new(@"\{\{(?<token>[^{}]+)\}\}", RegexOptions.Compiled);

    private static readonly HashSet<string> VoidTags = new(StringComparer.OrdinalIgnoreCase)
    {
        "br", "hr", "img", "input", "meta", "link", "area", "base", "col", "embed", "source", "track", "wbr",
    };

    private static readonly Regex HidesVisibilityRegex = new(
        @"(?:^|;)\s*visibility\s*:\s*hidden\s*(?:!important\s*)?(?:;|$)", RegexOptions.Compiled | RegexOptions.IgnoreCase);
    private static readonly Regex HidesDisplayRegex = new(
        @"(?:^|;)\s*display\s*:\s*none\s*(?:!important\s*)?(?:;|$)", RegexOptions.Compiled | RegexOptions.IgnoreCase);
    private static readonly Regex ShowsVisibilityRegex = new(
        @"(?:^|;)\s*visibility\s*:\s*visible\s*(?:!important\s*)?(?:;|$)", RegexOptions.Compiled | RegexOptions.IgnoreCase);
    private static readonly Regex ShowsDisplayRegex = new(
        @"(?:^|;)\s*display\s*:\s*(?!none\b)[a-z-]+\s*(?:!important\s*)?(?:;|$)", RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private readonly List<Selector> _hiding = [];

    private sealed record Element(string Tag, HashSet<string> Classes);

    // One compound per step of a descendant selector: a tag and the classes it needs.
    private sealed record Compound(string? Tag, string[] Classes);

    // Display says which property the rule sets, and Order where in the style sheet it came.
    private sealed record Selector(Compound[] Steps, bool Display, int Order);

    public AnkiTemplateCss(string? css)
    {
        if (string.IsNullOrWhiteSpace(css))
            return;

        var showing = new List<Selector>();
        var order = 0;
        foreach (Match rule in RuleRegex.Matches(WithoutAtRules(CommentRegex.Replace(css, string.Empty))))
        {
            var body = rule.Groups["body"].Value;
            order++;
            foreach (var text in rule.Groups["selectors"].Value.Split(','))
            {
                if (ParseSelector(text) is not { } steps)
                    continue;
                if (HidesVisibilityRegex.IsMatch(body))
                    _hiding.Add(new Selector(steps, false, order));
                if (HidesDisplayRegex.IsMatch(body))
                    _hiding.Add(new Selector(steps, true, order));
                if (ShowsVisibilityRegex.IsMatch(body))
                    showing.Add(new Selector(steps, false, order));
                if (ShowsDisplayRegex.IsMatch(body))
                    showing.Add(new Selector(steps, true, order));
            }
        }

        // A later rule for the same kind of element that is at least as specific and sets the same
        // property back undoes the hiding. A less specific one, or one for another property such as
        // a grid layout, does not.
        _hiding.RemoveAll(hiding => showing.Any(shown =>
            shown.Display == hiding.Display
            && shown.Order > hiding.Order
            && shown.Steps.Length >= hiding.Steps.Length
            && SameCompound(shown.Steps[^1], hiding.Steps[^1])));
    }

    /// <summary>The style sheet with every at-rule removed, braces and all.</summary>
    private static string WithoutAtRules(string css)
    {
        var kept = new System.Text.StringBuilder(css.Length);
        for (var i = 0; i < css.Length; i++)
        {
            if (css[i] != '@')
            {
                kept.Append(css[i]);
                continue;
            }

            var brace = css.IndexOf('{', i);
            var semicolon = css.IndexOf(';', i);
            if (brace < 0 || (semicolon >= 0 && semicolon < brace))
            {
                i = semicolon < 0 ? css.Length : semicolon;
                continue;
            }

            var depth = 0;
            for (i = brace; i < css.Length; i++)
            {
                if (css[i] == '{')
                    depth++;
                else if (css[i] == '}' && --depth == 0)
                    break;
            }
        }

        return kept.ToString();
    }

    public bool HidesAnything => _hiding.Count > 0;

    /// <summary>
    /// The field names a template places only inside hidden elements, so a person never sees them
    /// when the template is rendered. A field that appears anywhere visible is not in the set.
    /// </summary>
    public HashSet<string> HiddenFields(string template)
    {
        var shown = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var hidden = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (!HidesAnything || string.IsNullOrEmpty(template))
            return hidden;

        var stack = new List<Element>();
        var position = 0;
        foreach (Match tag in TagRegex.Matches(template))
        {
            Visit(template[position..tag.Index], stack, shown, hidden);
            position = tag.Index + tag.Length;

            var name = tag.Groups["name"].Value;
            if (tag.Groups["close"].Success)
            {
                var open = stack.FindLastIndex(e => string.Equals(e.Tag, name, StringComparison.OrdinalIgnoreCase));
                if (open >= 0)
                    stack.RemoveRange(open, stack.Count - open);
            }
            else if (!tag.Groups["self"].Success && !VoidTags.Contains(name))
            {
                var classes = ClassAttributeRegex.Match(tag.Groups["attrs"].Value) is { Success: true } match
                    ? match.Groups["v"].Value.Split([' ', '\t', '\r', '\n'], StringSplitOptions.RemoveEmptyEntries)
                    : [];
                stack.Add(new Element(name.ToLowerInvariant(), new HashSet<string>(classes, StringComparer.Ordinal)));
            }
        }

        Visit(template[position..], stack, shown, hidden);
        hidden.ExceptWith(shown);
        return hidden;
    }

    private void Visit(string text, List<Element> stack, HashSet<string> shown, HashSet<string> hidden)
    {
        foreach (Match marker in MarkerRegex.Matches(text))
        {
            var token = marker.Groups["token"].Value.Trim();
            if (token.Length == 0 || token[0] is '#' or '^' or '/')
                continue;

            var field = token[(token.LastIndexOf(':') + 1)..].Trim();
            if (IsHidden(stack))
                hidden.Add(field);
            else
                shown.Add(field);
        }
    }

    private bool IsHidden(List<Element> stack)
    {
        for (var i = 0; i < stack.Count; i++)
        {
            if (_hiding.Any(selector => Matches(selector, stack, i)))
                return true;
        }

        return false;
    }

    private static bool Matches(Selector selector, List<Element> stack, int index)
    {
        var steps = selector.Steps;
        if (!Fits(steps[^1], stack[index]))
            return false;

        var next = steps.Length - 2;
        for (var i = index - 1; i >= 0 && next >= 0; i--)
        {
            if (Fits(steps[next], stack[i]))
                next--;
        }

        return next < 0;
    }

    private static bool SameCompound(Compound a, Compound b) =>
        a.Tag == b.Tag && a.Classes.Length == b.Classes.Length && a.Classes.Order().SequenceEqual(b.Classes.Order());

    private static bool Fits(Compound compound, Element element) =>
        (compound.Tag is null || compound.Tag == element.Tag) && compound.Classes.All(element.Classes.Contains);

    private static Compound[]? ParseSelector(string text)
    {
        var steps = new List<Compound>();
        foreach (var part in text.Replace(">", " ", StringComparison.Ordinal).Split([' ', '\t', '\r', '\n'], StringSplitOptions.RemoveEmptyEntries))
        {
            // Anything beyond tags and classes, such as an id, an attribute or a pseudo class, is not read.
            if (!Regex.IsMatch(part, @"^[a-zA-Z0-9]*(\.[a-zA-Z0-9_-]+)*$") || part == ".")
                return null;

            var pieces = part.Split('.');
            var tag = pieces[0].Length > 0 ? pieces[0].ToLowerInvariant() : null;
            steps.Add(new Compound(tag, pieces[1..]));
        }

        return steps.Count > 0 ? [.. steps] : null;
    }
}
