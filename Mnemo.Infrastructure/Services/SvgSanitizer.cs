using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml;

namespace Mnemo.Infrastructure.Services;

/// <summary>
/// Rewrites an SVG so that it holds drawing and nothing else. What is kept is an allowlist of
/// drawing elements and presentation attributes. Everything outside it is dropped, together with
/// the children of a dropped element.
/// </summary>
/// <remarks>
/// A stored SVG is served from the loopback host, where a script in it would run with the host's
/// origin if the file were opened as a page. The file is parsed with DTD processing off, so a
/// DOCTYPE is skipped and an entity it declared is never expanded. A reference to an entity that
/// was not declared in the file is a parse error and refuses the file. Links and url() values
/// that leave the document are dropped, so a card cannot load anything from the network.
/// </remarks>
public static class SvgSanitizer
{
    /// <summary>Elements nested deeper than this are refused, which bounds the work a hostile file can ask for.</summary>
    private const int MaxDepth = 64;

    /// <summary>A file with more elements than this is refused.</summary>
    private const int MaxElements = 20_000;

    /// <summary>The most shapes a file may draw once every use element is expanded.</summary>
    private const int MaxExpandedElements = 100_000;

    private const string SvgNamespace = "http://www.w3.org/2000/svg";
    private const string XlinkNamespace = "http://www.w3.org/1999/xlink";
    private const string XmlNamespace = "http://www.w3.org/XML/1998/namespace";
    private const string XmlnsNamespace = "http://www.w3.org/2000/xmlns/";

    private static readonly HashSet<string> Elements = new(StringComparer.Ordinal)
    {
        "svg", "g", "defs", "symbol", "use", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon",
        "text", "tspan", "textPath", "title", "desc", "linearGradient", "radialGradient", "stop", "clipPath",
        "mask", "pattern", "marker",
    };

    private static readonly HashSet<string> Attributes = new(StringComparer.Ordinal)
    {
        "id", "class", "style", "transform", "d", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry",
        "fx", "fy", "width", "height", "points", "viewBox", "preserveAspectRatio", "version", "pathLength",
        "dx", "dy", "rotate", "textLength", "lengthAdjust", "startOffset", "method", "spacing",
        "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap",
        "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset", "opacity",
        "color", "display", "visibility", "overflow", "vector-effect", "shape-rendering", "paint-order",
        "clip-path", "clip-rule", "mask", "marker-start", "marker-mid", "marker-end",
        "font-family", "font-size", "font-style", "font-weight", "font-variant", "text-anchor",
        "text-decoration", "letter-spacing", "word-spacing", "dominant-baseline", "alignment-baseline",
        "baseline-shift", "writing-mode", "direction",
        "offset", "stop-color", "stop-opacity", "gradientUnits", "gradientTransform", "spreadMethod",
        "clipPathUnits", "maskUnits", "maskContentUnits", "patternUnits", "patternContentUnits",
        "patternTransform", "markerWidth", "markerHeight", "markerUnits", "refX", "refY", "orient",
    };

    // Properties a style attribute may set. Each is also a presentation attribute, so nothing is
    // lost by refusing the rest.
    private static readonly HashSet<string> StyleProperties = new(StringComparer.Ordinal)
    {
        "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap",
        "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset", "opacity",
        "color", "display", "visibility", "overflow", "vector-effect", "shape-rendering", "paint-order",
        "clip-rule", "font-family", "font-size", "font-style", "font-weight", "font-variant", "text-anchor",
        "text-decoration", "letter-spacing", "word-spacing", "dominant-baseline", "alignment-baseline",
        "baseline-shift", "writing-mode", "direction", "stop-color", "stop-opacity",
        "clip-path", "mask", "marker-start", "marker-mid", "marker-end",
    };

    // A style value is colours, numbers with units, keywords and quoted family names. The only
    // function calls are a local url(#id) and the colour functions. A backslash, an at-rule or any
    // other bracket does not match, so an escaped or nested form of a hostile value is refused.
    private static readonly Regex StyleValue = new(
        @"^(?:[#\w\s.,%+\-/'""]|url\(\s*['""]?#[\w.\-]+['""]?\s*\)|(?:rgba?|hsla?)\([\d\s.,%+\-/a-z]*\))+$",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.Compiled);

    private static readonly Regex LocalReference = new(@"url\(\s*['""]?#(?<id>[\w.-]+)", RegexOptions.Compiled);

    private static readonly Regex UnsafeValue = new(
        @"javascript\s*:|\bdata\s*:|@import|expression\s*\(|-moz-binding|url\s*\(\s*(?!['""]?\s*#)",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    /// <summary>
    /// The sanitized document as UTF-8 bytes. Throws <see cref="InvalidDataException"/> when the
    /// bytes are not a well formed SVG document, or are larger than an image may be.
    /// </summary>
    public static byte[] Sanitize(ReadOnlySpan<byte> svg)
    {
        if (svg.Length > ImageContentType.MaxImageBytes)
            throw new InvalidDataException("The SVG is too large.");

        try
        {
            var clean = Rewrite(svg.ToArray());
            if (clean.Length > ImageContentType.MaxImageBytes)
                throw new InvalidDataException("The SVG is too large.");
            CheckExpansion(clean);
            return clean;
        }
        catch (XmlException ex)
        {
            throw new InvalidDataException("The file is not a valid SVG image.", ex);
        }
    }

    /// <summary>
    /// A use element draws the element it names again. Nested uses multiply, so the drawing is
    /// counted as a browser would expand it and a file that asks for too much is refused.
    /// </summary>
    private static void CheckExpansion(byte[] clean)
    {
        var document = System.Xml.Linq.XDocument.Load(new MemoryStream(clean, writable: false));
        var byId = new Dictionary<string, System.Xml.Linq.XElement>(StringComparer.Ordinal);
        foreach (var element in document.Descendants())
        {
            var id = (string?)element.Attribute("id");
            if (!string.IsNullOrEmpty(id))
                byId.TryAdd(id, element);
        }

        var sizes = new Dictionary<System.Xml.Linq.XElement, long>();
        var active = new HashSet<System.Xml.Linq.XElement>();

        long Size(System.Xml.Linq.XElement element)
        {
            if (sizes.TryGetValue(element, out var known))
                return known;
            if (!active.Add(element))
                throw new InvalidDataException("The SVG draws an element inside itself.");

            long total = 1;
            if (element.Name.LocalName == "use")
            {
                var href = (string?)element.Attribute("href") ?? (string?)element.Attribute(System.Xml.Linq.XName.Get("href", XlinkNamespace));
                if (href is { Length: > 1 } && byId.TryGetValue(href.Trim()[1..], out var target))
                    total += Size(target);
            }

            // A pattern, marker, mask or clip path is drawn again wherever a paint or a mark refers to it.
            foreach (var attribute in element.Attributes())
            {
                foreach (Match reference in LocalReference.Matches(attribute.Value))
                {
                    if (byId.TryGetValue(reference.Groups["id"].Value, out var painted))
                        total += Size(painted);
                }
            }

            foreach (var child in element.Elements())
            {
                total += Size(child);
                if (total > MaxExpandedElements)
                    throw new InvalidDataException("The SVG draws too many shapes.");
            }

            active.Remove(element);
            sizes[element] = total;
            return total;
        }

        if (Size(document.Root!) > MaxExpandedElements)
            throw new InvalidDataException("The SVG draws too many shapes.");
    }

    private static byte[] Rewrite(byte[] source)
    {
        var settings = new XmlReaderSettings
        {
            DtdProcessing = DtdProcessing.Ignore,
            XmlResolver = null,
            IgnoreComments = true,
            IgnoreProcessingInstructions = true,
            MaxCharactersInDocument = ImageContentType.MaxImageBytes,
            MaxCharactersFromEntities = 0,
        };

        using var input = new MemoryStream(source, writable: false);
        using var reader = XmlReader.Create(input, settings);
        using var output = new MemoryStream();
        var writerSettings = new XmlWriterSettings
        {
            Encoding = new UTF8Encoding(false),
            OmitXmlDeclaration = true,
            CloseOutput = false,
        };

        var wroteRoot = false;
        var skipping = 0;
        var open = 0;
        var elements = 0;
        using (var writer = XmlWriter.Create(output, writerSettings))
        {
            while (reader.Read())
            {
                if (reader.Depth > MaxDepth)
                    throw new InvalidDataException("The SVG nests its elements too deeply.");

                switch (reader.NodeType)
                {
                    case XmlNodeType.Element:
                        var empty = reader.IsEmptyElement;
                        if (skipping > 0)
                        {
                            if (!empty)
                                skipping++;
                            break;
                        }

                        if (!IsAllowedElement(reader, wroteRoot))
                        {
                            if (!wroteRoot)
                                throw new InvalidDataException("The file is not an SVG image.");
                            if (!empty)
                                skipping = 1;
                            break;
                        }

                        if (++elements > MaxElements)
                            throw new InvalidDataException("The SVG has too many elements.");

                        wroteRoot = true;
                        writer.WriteStartElement(reader.LocalName, SvgNamespace);
                        CopyAttributes(reader, writer);
                        if (empty)
                        {
                            writer.WriteEndElement();
                        }
                        else
                        {
                            open++;
                        }
                        break;

                    case XmlNodeType.EndElement:
                        if (skipping > 0)
                        {
                            skipping--;
                            break;
                        }

                        open--;
                        writer.WriteEndElement();
                        break;

                    case XmlNodeType.Text:
                    case XmlNodeType.CDATA:
                    case XmlNodeType.Whitespace:
                    case XmlNodeType.SignificantWhitespace:
                        if (skipping == 0 && open > 0)
                            writer.WriteString(reader.Value);
                        break;
                }
            }
        }

        if (!wroteRoot)
            throw new InvalidDataException("The file is not an SVG image.");
        return output.ToArray();
    }

    private static bool IsAllowedElement(XmlReader reader, bool wroteRoot) =>
        reader.NamespaceURI == SvgNamespace
        && Elements.Contains(reader.LocalName)
        && (wroteRoot || reader.LocalName == "svg");

    private static void CopyAttributes(XmlReader reader, XmlWriter writer)
    {
        if (!reader.MoveToFirstAttribute())
            return;

        do
        {
            var value = reader.Value;
            switch (reader.NamespaceURI)
            {
                case "" when reader.LocalName == "style":
                    var style = CleanStyle(value);
                    if (style.Length > 0)
                        writer.WriteAttributeString("style", style);
                    break;

                case "" when Attributes.Contains(reader.LocalName):
                    if (!IsSafeValue(value) || (StyleProperties.Contains(reader.LocalName) && !StyleValue.IsMatch(value.Trim())))
                        break;
                    writer.WriteAttributeString(reader.LocalName, value);
                    break;

                case "" when reader.LocalName == "href" && IsLocalReference(value):
                    writer.WriteAttributeString("href", value.Trim());
                    break;

                case XlinkNamespace when reader.LocalName == "href" && IsLocalReference(value):
                    writer.WriteAttributeString("xlink", "href", XlinkNamespace, value.Trim());
                    break;

                case XmlNamespace when reader.LocalName == "space":
                    writer.WriteAttributeString("xml", "space", XmlNamespace, value);
                    break;

                case XmlnsNamespace:
                    break;
            }
        }
        while (reader.MoveToNextAttribute());

        reader.MoveToElement();
    }

    private static bool IsLocalReference(string value) =>
        value.Trim().Length > 1 && value.Trim()[0] == '#';

    private static bool IsSafeValue(string value) => !UnsafeValue.IsMatch(value) && !value.Contains('\\');

    /// <summary>
    /// The declarations of a style attribute that set a known property to a plain value. A
    /// declaration that does not match is dropped and the rest are kept.
    /// </summary>
    private static string CleanStyle(string style)
    {
        if (style.Contains("/*", StringComparison.Ordinal))
            return string.Empty;

        var kept = new List<string>();
        foreach (var declaration in style.Split(';'))
        {
            var colon = declaration.IndexOf(':');
            if (colon < 0)
                continue;

            var property = declaration[..colon].Trim().ToLowerInvariant();
            var value = declaration[(colon + 1)..].Trim();
            if (StyleProperties.Contains(property) && value.Length > 0 && StyleValue.IsMatch(value))
                kept.Add($"{property}:{value}");
        }

        return string.Join(';', kept);
    }
}
