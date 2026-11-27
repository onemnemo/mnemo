using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using Mnemo.Infrastructure.Services;
using Xunit;

namespace Mnemo.Infrastructure.Tests;

public sealed class SvgSanitizerTests
{
    internal const string Hostile = """
        <?xml version="1.0" encoding="UTF-8"?>
        <!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://evil.test/svg11.dtd">
        <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="20" height="20" viewBox="0 0 20 20" onload="alert('onload')">
          <script>alert('script')</script>
          <foreignObject width="10" height="10"><div xmlns="http://www.w3.org/1999/xhtml">foreign</div></foreignObject>
          <image href="http://evil.test/pixel.png" width="1" height="1"/>
          <a xlink:href="http://evil.test/click"><rect id="linked" width="5" height="5" fill="url(http://evil.test/fill)" onclick="alert('click')"/></a>
          <use xlink:href="http://evil.test/other.svg#shape"/>
          <circle id="kept" cx="10" cy="10" r="4" fill="#c33" stroke="url(#grad)" style="fill:red;background:url(http://evil.test/bg)"/>
          <style>@import url(http://evil.test/a.css); .x { fill: blue }</style>
        </svg>
        """;

    internal static readonly string[] Payloads =
    [
        "script", "alert", "onload", "onclick", "foreignObject", "foreign", "http://evil.test", "<image", "@import", "DOCTYPE",
    ];

    [Fact]
    public void Sanitize_DropsEverythingThatCanRunOrLoad_AndKeepsTheDrawing()
    {
        var clean = Encoding.UTF8.GetString(SvgSanitizer.Sanitize(Encoding.UTF8.GetBytes(Hostile)));

        foreach (var payload in Payloads)
            Assert.DoesNotContain(payload, clean, System.StringComparison.OrdinalIgnoreCase);
        Assert.Contains("id=\"kept\"", clean);
        Assert.Contains("fill=\"#c33\"", clean);
        Assert.Contains("stroke=\"url(#grad)\"", clean);
        Assert.Contains("viewBox=\"0 0 20 20\"", clean);
    }

    private static string Clean(string svg) => Encoding.UTF8.GetString(SvgSanitizer.Sanitize(Encoding.UTF8.GetBytes(svg)));

    private const string Open = "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:xlink=\"http://www.w3.org/1999/xlink\" viewBox=\"0 0 10 10\">";

    [Fact]
    public void Sanitize_KeepsLocalReferencesAndPlainInlineStyle()
    {
        var svg = Open + """
              <defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient><path id="p" d="M0 0L5 5"/></defs>
              <use xlink:href="#p" fill="url(#g)" style="fill: #123; stroke:rgb(1, 2, 3);stroke-width:2px;font-family:'Noto Sans', serif;opacity:.5"/>
            </svg>
            """;

        var clean = Clean(svg);

        Assert.Contains("style=\"fill:#123;stroke:rgb(1, 2, 3);stroke-width:2px;font-family:'Noto Sans', serif;opacity:.5\"", clean);
        Assert.Contains("href=\"#p\"", clean);
        Assert.Contains("<linearGradient id=\"g\">", clean);
    }

    [Theory]
    [InlineData("<style>@import url(http://evil.test/a.css)</style>")]
    [InlineData("<style><![CDATA[@import url(http://evil.test/a.css)]]></style>")]
    [InlineData("<style>@imp<!-- split -->ort url(http://evil.test/a.css)</style>")]
    [InlineData("<style>@import url(http://evil.test/a.css) <b>x</b> .a{fill:red}</style>")]
    [InlineData("<style>.a{fill:red}</style><style>@import url(http://evil.test/a.css)</style>")]
    [InlineData("<style>.a{background:image-set('http://evil.test/a.png' 1x)}</style>")]
    [InlineData("<style>.a{background:u&#114;l(http://evil.test/a.png)}</style>")]
    [InlineData("<style>.a{background:u\\72l(http://evil.test/a.png)}</style>")]
    [InlineData("<rect width=\"1\" height=\"1\" style=\"background:url(http://evil.test/a.png)\"/>")]
    [InlineData("<rect width=\"1\" height=\"1\" style=\"fill:u\\72l(http://evil.test/a.png)\"/>")]
    [InlineData("<rect width=\"1\" height=\"1\" style=\"fill:\\75rl(http://evil.test/a.png)\"/>")]
    [InlineData("<rect width=\"1\" height=\"1\" style=\"fill:url(http://evil.test/a.png)\"/>")]
    [InlineData("<rect width=\"1\" height=\"1\" style=\"fill:red;/**/background:url(http://evil.test/a.png)\"/>")]
    [InlineData("<rect width=\"1\" height=\"1\" style=\"fill:image-set('http://evil.test/a.png' 1x)\"/>")]
    [InlineData("<rect width=\"1\" height=\"1\" style=\"fill:red;@import url(http://evil.test/a.css)\"/>")]
    [InlineData("<rect width=\"1\" height=\"1\" style=\"behavior:url(http://evil.test/a.htc)\"/>")]
    [InlineData("<rect width=\"1\" height=\"1\" style=\"-moz-binding:url(http://evil.test/a.xml)\"/>")]
    [InlineData("<rect width=\"1\" height=\"1\" style=\"width:expression(alert(1))\"/>")]
    [InlineData("<rect width=\"1\" height=\"1\" style=\"fill:url(#a) url(http://evil.test/a.png)\"/>")]
    [InlineData("<rect width=\"1\" height=\"1\" fill=\"url(http://evil.test/a.png)\"/>")]
    [InlineData("<rect width=\"1\" height=\"1\" fill=\"u\\72l(http://evil.test/a.png)\"/>")]
    public void Sanitize_DropsEveryFormOfAStyleThatReachesTheNetwork(string element)
    {
        var clean = Clean(Open + element + "</svg>");

        Assert.DoesNotContain("evil", clean, System.StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("@import", clean, System.StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("<style", clean, System.StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("image-set", clean, System.StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("\\", clean);
        Assert.DoesNotContain("expression", clean, System.StringComparison.OrdinalIgnoreCase);
        Assert.Equal(clean, Clean(clean));
    }

    [Fact]
    public void Sanitize_KeepsTheSafeDeclarationsBesideAnUnsafeOne()
    {
        var clean = Clean(Open + "<rect width=\"1\" height=\"1\" style=\"fill:red;background:url(http://evil.test/a.png);stroke:url(#g)\"/></svg>");

        Assert.Contains("style=\"fill:red;stroke:url(#g)\"", clean);
    }

    [Theory]
    [InlineData("<rect width=\"1\" height=\"1\" fill=\"url(<![CDATA[http://evil.test/a.png]]>)\"/>")]
    [InlineData("<rect width=\"1\" height=\"1\" fill=\"url(<!-- x -->http://evil.test/a.png)\"/>")]
    public void Sanitize_RefusesAnAttributeValueThatHoldsMarkup(string element) =>
        Assert.Throws<InvalidDataException>(() => Clean(Open + element + "</svg>"));

    [Theory]
    [InlineData("<script xmlns=\"http://www.w3.org/2000/svg\">alert(1)</script>")]
    [InlineData("<svg:script xmlns:svg=\"http://www.w3.org/2000/svg\">alert(1)</svg:script>")]
    [InlineData("<SCRIPT>alert(1)</SCRIPT>")]
    [InlineData("<?xml-stylesheet href=\"http://evil.test/a.css\"?>")]
    [InlineData("<animate attributeName=\"href\" to=\"javascript:alert(1)\"/>")]
    [InlineData("<set attributeName=\"onload\" to=\"alert(1)\"/>")]
    [InlineData("<g><SVG xmlns=\"http://www.w3.org/2000/svg\"><rect onload=\"alert(1)\"/></SVG></g>")]
    public void Sanitize_DropsScriptAndAnimationInEveryNamespaceAndCase(string element)
    {
        var clean = Clean(Open + element + "<rect width=\"1\" height=\"1\"/></svg>");

        Assert.DoesNotContain("alert", clean);
        Assert.DoesNotContain("evil", clean);
        Assert.DoesNotContain("script", clean, System.StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("animate", clean);
        Assert.Contains("<rect", clean);
    }

    [Fact]
    public void Sanitize_RefusesAUseChainThatDoublesAtEveryLevel()
    {
        var builder = new StringBuilder(Open).Append("<defs><g id=\"g0\"><rect width=\"1\" height=\"1\"/></g>");
        for (var level = 1; level <= 40; level++)
            builder.Append($"<g id=\"g{level}\"><use href=\"#g{level - 1}\"/><use href=\"#g{level - 1}\"/></g>");
        builder.Append("</defs><use href=\"#g40\"/></svg>");

        Assert.Throws<InvalidDataException>(() => Clean(builder.ToString()));
    }

    [Fact]
    public void Sanitize_RefusesAUseThatDrawsItsOwnAncestor()
    {
        Assert.Throws<InvalidDataException>(() => Clean(Open + "<g id=\"a\"><use href=\"#a\"/></g></svg>"));
    }

    [Fact]
    public void Sanitize_AcceptsAModestNumberOfUses()
    {
        var builder = new StringBuilder(Open).Append("<defs><path id=\"p\" d=\"M0 0L1 1\"/></defs>");
        for (var i = 0; i < 500; i++)
            builder.Append("<use href=\"#p\"/>");
        builder.Append("</svg>");

        Assert.Contains("<use", Clean(builder.ToString()));
    }

    [Fact]
    public void Sanitize_RefusesTooManyElements()
    {
        var svg = Open + string.Concat(Enumerable.Repeat("<rect width=\"1\" height=\"1\"/>", 20_001)) + "</svg>";

        Assert.Throws<InvalidDataException>(() => Clean(svg));
    }

    [Fact]
    public void Sanitize_RefusesAFileLargerThanAnImageMayBe_BeforeParsingIt()
    {
        var bytes = new byte[ImageContentType.MaxImageBytes + 1];

        Assert.Throws<InvalidDataException>(() => SvgSanitizer.Sanitize(bytes));
    }

    [Fact]
    public void Sanitize_RefusesEntityExpansionOfTheBillionLaughsKind()
    {
        var svg = """
            <?xml version="1.0"?>
            <!DOCTYPE svg [
              <!ENTITY a "aaaaaaaaaa">
              <!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;">
              <!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;">
              <!ENTITY d "&c;&c;&c;&c;&c;&c;&c;&c;&c;&c;">
            ]>
            <svg xmlns="http://www.w3.org/2000/svg"><text>&d;</text></svg>
            """;

        Assert.Throws<InvalidDataException>(() => Clean(svg));
    }

    [Theory]
    [InlineData("mask", "image-set('http://evil.test/x.png' 1x)")]
    [InlineData("marker-end", "-webkit-image-set('http://evil.test/x.png' 1x)")]
    [InlineData("fill", "src('http://evil.test')")]
    [InlineData("stroke", "var(--x)")]
    [InlineData("clip-path", "url(http://evil.test/a.svg#c)")]
    [InlineData("marker-start", "url(#a) image-set('http://evil.test/x.png' 1x)")]
    [InlineData("font-family", "attr(data-x)")]
    public void Sanitize_AppliesTheStyleAllowlistToPresentationAttributes(string name, string value)
    {
        var clean = Clean(Open + $"<rect width=\"1\" height=\"1\" {name}=\"{value}\"/></svg>");

        Assert.DoesNotContain("evil", clean);
        Assert.DoesNotContain("image-set", clean);
        Assert.DoesNotContain("src(", clean);
        Assert.DoesNotContain("var(", clean);
        Assert.DoesNotContain(name + "=", clean);
    }

    [Theory]
    [InlineData("fill=\"url('#a')\"", "fill=\"url('#a')\"")]
    [InlineData("fill=\"url(&quot;#a&quot;)\"", "fill=\"url(&quot;#a&quot;)\"")]
    [InlineData("style=\"fill:url('#a');stroke:url(&quot;#a&quot;)\"", "style=\"fill:url('#a');stroke:url(&quot;#a&quot;)\"")]
    [InlineData("fill=\"#c33\" stroke=\"rgb(1,2,3)\" font-family=\"'Noto Sans', serif\"", "fill=\"#c33\" stroke=\"rgb(1,2,3)\" font-family=\"'Noto Sans', serif\"")]
    public void Sanitize_KeepsQuotedLocalReferencesAndPlainPresentationValues(string attributes, string expected)
    {
        var clean = Clean(Open + $"<rect width=\"1\" height=\"1\" {attributes}/></svg>");

        Assert.Contains(expected, clean);
    }

    [Fact]
    public void Sanitize_RefusesPatternsAndMarkersThatMultiplyAtEveryLevel()
    {
        var builder = new StringBuilder(Open).Append("<defs><pattern id=\"p0\" width=\"1\" height=\"1\"><rect width=\"1\" height=\"1\"/></pattern>");
        for (var level = 1; level <= 40; level++)
        {
            var kind = level % 2 == 0 ? "pattern" : "marker";
            var attribute = kind == "pattern" ? "fill" : "marker-end";
            var previous = (level - 1) % 2 == 0 ? "pattern" : "marker";
            var previousAttribute = previous == "pattern" ? "fill" : "marker-end";
            builder.Append($"<{kind} id=\"p{level}\"><rect {previousAttribute}=\"url(#p{level - 1})\"/><rect {previousAttribute}=\"url(#p{level - 1})\"/></{kind}>");
        }

        builder.Append("</defs><rect width=\"9\" height=\"9\" fill=\"url(#p40)\"/></svg>");

        Assert.Throws<InvalidDataException>(() => Clean(builder.ToString()));
    }

    [Fact]
    public void Sanitize_AcceptsAFewPaintsThatSharePatternsAndGradients()
    {
        var builder = new StringBuilder(Open).Append("<defs><pattern id=\"p\" width=\"1\" height=\"1\"><rect width=\"1\" height=\"1\"/></pattern></defs>");
        for (var i = 0; i < 300; i++)
            builder.Append("<rect width=\"1\" height=\"1\" fill=\"url(#p)\"/>");
        builder.Append("</svg>");

        Assert.Contains("url(#p)", Clean(builder.ToString()));
    }

    [Fact]
    public void Sanitize_OutputIsStableForEveryHostileInput()
    {
        foreach (var payload in new[] { Hostile, Open + "<rect style=\"fill:u\\72l(http://evil.test/a.png);stroke:red\" width=\"1\" height=\"1\"/></svg>" })
        {
            var once = SvgSanitizer.Sanitize(Encoding.UTF8.GetBytes(payload));
            Assert.Equal(once, SvgSanitizer.Sanitize(once));
        }
    }

    [Fact]
    public void Sanitize_IsStableWhenRunAgainOnItsOwnOutput()
    {
        var once = SvgSanitizer.Sanitize(Encoding.UTF8.GetBytes(Hostile));

        Assert.Equal(once, SvgSanitizer.Sanitize(once));
    }

    [Fact]
    public void Sanitize_RefusesAnEntityReference()
    {
        var svg = """
            <?xml version="1.0"?>
            <!DOCTYPE svg [<!ENTITY secret SYSTEM "file:///etc/passwd"><!ENTITY big "aaaaaaaaaa">]>
            <svg xmlns="http://www.w3.org/2000/svg"><text>&secret;&big;</text></svg>
            """;

        Assert.Throws<InvalidDataException>(() => SvgSanitizer.Sanitize(Encoding.UTF8.GetBytes(svg)));
    }

    [Fact]
    public void Sanitize_SkipsADoctypeThatDeclaresEntitiesNobodyUses()
    {
        var svg = """
            <!DOCTYPE svg [<!ENTITY secret SYSTEM "file:///etc/passwd">]>
            <svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>
            """;

        var clean = Encoding.UTF8.GetString(SvgSanitizer.Sanitize(Encoding.UTF8.GetBytes(svg)));

        Assert.DoesNotContain("ENTITY", clean);
        Assert.Contains("<rect", clean);
    }

    [Theory]
    [InlineData("<html><body>hi</body></html>")]
    [InlineData("<svg><rect/></svg>")]
    [InlineData("<svg xmlns=\"http://www.w3.org/2000/svg\"><rect></svg>")]
    [InlineData("not xml at all")]
    [InlineData("")]
    public void Sanitize_RefusesWhatIsNotAnSvgDocument(string text) =>
        Assert.Throws<InvalidDataException>(() => SvgSanitizer.Sanitize(Encoding.UTF8.GetBytes(text)));

    [Fact]
    public void Sanitize_RefusesAnElementNestedTooDeeply()
    {
        var svg = "<svg xmlns=\"http://www.w3.org/2000/svg\">" + string.Concat(Enumerable.Repeat("<g>", 200)) + string.Concat(Enumerable.Repeat("</g>", 200)) + "</svg>";

        Assert.Throws<InvalidDataException>(() => SvgSanitizer.Sanitize(Encoding.UTF8.GetBytes(svg)));
    }

    [Theory]
    [InlineData("<?xml version=\"1.0\"?><svg/>", ".svg")]
    [InlineData("﻿  \n<svg xmlns=\"http://www.w3.org/2000/svg\"/>", ".svg")]
    [InlineData("<!-- made by a tool --><svg/>", ".svg")]
    [InlineData("<html></html>", null)]
    [InlineData("GIF89a", ".gif")]
    public void DetectExtension_RecognisesTheXmlSignature(string text, string? expected)
    {
        var bytes = Encoding.UTF8.GetBytes(text);

        Assert.Equal(expected, ImageContentType.DetectExtension(bytes.AsSpan(0, System.Math.Min(bytes.Length, ImageContentType.HeaderBytes))));
    }

    [Fact]
    public async Task SaveAsync_StoresTheSanitizedBytesUnderTheirOwnHash()
    {
        var directory = Path.Combine(Path.GetTempPath(), $"mnemo-svg-{System.Guid.NewGuid():N}");
        var store = TestImages.Store(directory);
        try
        {
            await using var upload = new MemoryStream(Encoding.UTF8.GetBytes(Hostile));
            var id = await store.SaveAsync(upload, ".svg");

            Assert.EndsWith(".svg", id);
            var stored = await File.ReadAllBytesAsync(Path.Combine(directory, id));
            Assert.Equal(id, System.Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(stored)) + ".svg");
            var text = Encoding.UTF8.GetString(stored);
            foreach (var payload in Payloads)
                Assert.DoesNotContain(payload, text, System.StringComparison.OrdinalIgnoreCase);
            Assert.Equal(id, Assert.Single(Directory.GetFiles(directory).Select(Path.GetFileName)));
        }
        finally
        {
            if (Directory.Exists(directory))
                Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public async Task SaveAsync_RefusesAnSvgWithAnEntity_AndLeavesNothingOnDisk()
    {
        var directory = Path.Combine(Path.GetTempPath(), $"mnemo-svg-{System.Guid.NewGuid():N}");
        var store = TestImages.Store(directory);
        var svg = "<?xml version=\"1.0\"?><!DOCTYPE svg [<!ENTITY x \"boom\">]><svg xmlns=\"http://www.w3.org/2000/svg\"><text>&x;</text></svg>";
        try
        {
            await using var upload = new MemoryStream(Encoding.UTF8.GetBytes(svg));
            await Assert.ThrowsAsync<InvalidDataException>(() => store.SaveAsync(upload, ".svg"));

            Assert.Empty(Directory.GetFiles(directory));
        }
        finally
        {
            if (Directory.Exists(directory))
                Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public async Task SaveAsync_RefusesAnSvgThatClaimsToBeAPng()
    {
        var directory = Path.Combine(Path.GetTempPath(), $"mnemo-svg-{System.Guid.NewGuid():N}");
        var store = TestImages.Store(directory);
        try
        {
            await using var upload = new MemoryStream(Encoding.UTF8.GetBytes(Hostile));
            await Assert.ThrowsAsync<InvalidDataException>(() => store.SaveAsync(upload, ".png"));

            Assert.Empty(Directory.GetFiles(directory));
        }
        finally
        {
            if (Directory.Exists(directory))
                Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public async Task RestoreAsync_RefusesAnSvgThatChangesWhenItIsCleaned_AndRestoresOneThatDoesNot()
    {
        var directory = Path.Combine(Path.GetTempPath(), $"mnemo-svg-{System.Guid.NewGuid():N}");
        var store = TestImages.Store(directory);
        var dirty = Encoding.UTF8.GetBytes(Hostile);
        var clean = SvgSanitizer.Sanitize(dirty);
        string Name(byte[] bytes) => System.Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(bytes)) + ".svg";
        try
        {
            Assert.False(await store.RestoreAsync(Name(dirty), dirty));
            Assert.True(await store.RestoreAsync(Name(clean), clean));
            Assert.Equal(Name(clean), Directory.GetFiles(directory).Select(Path.GetFileName).Single(file => file == Name(clean)));
        }
        finally
        {
            if (Directory.Exists(directory))
                Directory.Delete(directory, recursive: true);
        }
    }
}
