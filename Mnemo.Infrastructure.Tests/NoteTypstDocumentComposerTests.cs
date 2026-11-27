using Mnemo.Core.Models.Notes;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Notes.Markdown;
using Mnemo.Infrastructure.Services.Notes.Pdf;

namespace Mnemo.Infrastructure.Tests;

public sealed class NoteTypstDocumentComposerTests
{
    private sealed class FakeAssetResolver(string? result) : INoteTypstAssetResolver
    {
        public string? ResolveImagePath(string reference) => result;
    }

    private static string Compose(Note note, NotePdfExportOptions? options = null, INoteTypstAssetResolver? assets = null) =>
        NoteTypstDocumentComposer.Compose(note, options ?? new NotePdfExportOptions(), assets);

    private static Note NoteWith(params Block[] blocks) => new() { Title = "T", Blocks = blocks.ToList() };

    private static Block Leaf(BlockType type, string text, BlockPayload? payload = null) => new()
    {
        Id = type + "-id",
        Type = type,
        Spans = [InlineSpan.Plain(text)],
        Payload = payload ?? new EmptyPayload()
    };

    // === Golden output per block type ===

    [Fact]
    public void Heading1_EmitsARealHeadingStyledByThePreamble()
    {
        var typ = Compose(NoteWith(Leaf(BlockType.Heading1, "Chapter")), new NotePdfExportOptions { BaseFontSizePt = 11f });
        Assert.Contains("#heading(level: 1)[Chapter]", typ);
        Assert.Contains("#show heading.where(level: 1): set text(size: 19.25pt, weight: 700, tracking: -0.02em)", typ);
    }

    [Fact]
    public void BulletList_UsesDrawnDiscMarker()
    {
        var typ = Compose(NoteWith(Leaf(BlockType.BulletList, "point")));
        Assert.Contains("#list(marker: box(baseline: -0.05em, circle(radius: 0.11em, fill: black)))[point]", typ);
    }

    [Fact]
    public void NumberedList_StartsAtTheNumberItsFirstItemStores()
    {
        var block = Leaf(BlockType.NumberedList, "third");
        block.Meta["listStart"] = 3;
        var typ = Compose(NoteWith(block));
        Assert.Contains("#enum(start: 3, tight: false)[third]", typ);
    }

    [Fact]
    public void NumberedList_ImportedPastOne_PrintsFromItsStart()
    {
        var blocks = NoteBlockMarkdownConverter.Deserialize("# Steps\n\n8. eight\n9. nine");
        var typ = Compose(new Note { Title = "T", Blocks = blocks.ToList() });
        Assert.Contains("#enum(start: 8, tight: false)[eight][nine]", typ);
    }

    [Fact]
    public void NumberedList_IgnoresThePerItemNumberOlderImportsWrote()
    {
        var block = Leaf(BlockType.NumberedList, "third");
        block.Meta["listNumberIndex"] = 3;
        var typ = Compose(NoteWith(block));
        Assert.Contains("#enum(start: 1, tight: false)[third]", typ);
    }

    [Fact]
    public void NumberedList_StartOfZero_CountsAtADecimalDepthOnly()
    {
        var top = Leaf(BlockType.NumberedList, "zero");
        top.Meta["listStart"] = 0;
        var x = Leaf(BlockType.NumberedList, "x");
        x.Meta["listStart"] = 0;
        var bullet = Leaf(BlockType.BulletList, "a");
        bullet.Order = 1;
        bullet.Children = [x];

        var typ = Compose(NoteWith(top, bullet));

        Assert.Contains("#enum(start: 0, tight: false)[zero]", typ);
        Assert.Contains("#enum(start: 1, numbering: \"a.\", tight: false)[x]", typ);
    }

    [Fact]
    public void NumberedList_LaterItemsCountOnFromTheStart()
    {
        var eight = Leaf(BlockType.NumberedList, "eight");
        eight.Meta["listStart"] = 8;
        var nine = Leaf(BlockType.NumberedList, "nine");
        nine.Order = 1;
        nine.Meta["listStart"] = 2;
        var gap = Leaf(BlockType.Text, "gap");
        gap.Order = 2;
        var again = Leaf(BlockType.NumberedList, "again");
        again.Order = 3;

        var typ = Compose(NoteWith(eight, nine, gap, again));

        Assert.Contains("#enum(start: 8, tight: false)[eight][nine]\n\n", typ);
        Assert.Contains("#enum(start: 1, tight: false)[again]\n\n", typ);
    }

    [Fact]
    public void NumberedList_NestedRunUnderABulletStartsAtItsOwnNumber()
    {
        var x = Leaf(BlockType.NumberedList, "x");
        x.Meta["listStart"] = 3;
        var bullet = Leaf(BlockType.BulletList, "a");
        bullet.Children = [x];

        var typ = Compose(NoteWith(bullet));

        Assert.Contains("#enum(start: 3, numbering: \"a.\", tight: false)[x]", typ);
    }

    [Fact]
    public void Checklist_DrawsABoxTickedWhenDone()
    {
        var checked_ = Compose(NoteWith(Leaf(BlockType.Checklist, "done", new ChecklistPayload(true))));
        var unchecked_ = Compose(NoteWith(Leaf(BlockType.Checklist, "todo", new ChecklistPayload(false))));
        Assert.Contains("curve(", checked_);
        Assert.Contains("#strike(stroke: 0.6pt + rgb(\"#9e9e9e\"))[done]", checked_);
        Assert.DoesNotContain("curve(", unchecked_);
        Assert.DoesNotContain("#strike", unchecked_);
        Assert.Contains("#box(width: 0.8em, height: 0.8em, baseline: 0.1em, radius: 2pt, stroke: 0.8pt + rgb(\"#757575\"))], [todo])", unchecked_);
    }

    [Fact]
    public void Quote_EmitsLeftBorderedItalicBlock()
    {
        var typ = Compose(NoteWith(Leaf(BlockType.Quote, "wise words")));
        Assert.Contains("#block(above: 12.045pt, below: 12.045pt, inset: (top: 6.545pt, bottom: 6.545pt, left: 11pt), stroke: (left: 3pt + rgb(\"#9e9e9e\")))[#emph[wise words]]", typ);
    }

    [Fact]
    public void Code_EmitsRawWithLangAndEscapesStringLiteral()
    {
        var block = Leaf(BlockType.Code, "unused", new CodePayload("python", "print(\"a\\tb\")"));
        var typ = Compose(NoteWith(block));
        // Backslash doubled and quote escaped so the source survives as a Typst string literal.
        Assert.Contains("#raw(\"print(\\\"a\\\\tb\\\")\", block: true, lang: \"python\")", typ);
    }

    [Fact]
    public void Code_EmitsItsCaptionBelowTheBlockAndEscapesMarkup()
    {
        var block = Leaf(BlockType.Code, "unused", new CodePayload("python", "x = 1", Caption: "Step #1 [a]"));
        var typ = Compose(NoteWith(block));
        Assert.Contains("Step \\#1 \\[a\\]", typ);
        Assert.True(typ.IndexOf("#raw(", StringComparison.Ordinal) < typ.IndexOf("Step ", StringComparison.Ordinal));
    }

    [Fact]
    public void Code_WithoutACaptionEmitsNoCaptionLine()
    {
        var typ = Compose(NoteWith(Leaf(BlockType.Code, "unused", new CodePayload("python", "x = 1"))));
        Assert.DoesNotContain("#v(4pt)", typ);
    }

    [Fact]
    public void Equation_UsesDisplayStyleMitex()
    {
        var block = Leaf(BlockType.Equation, "ignored", new EquationPayload("\\sum_{i=1}^{n} i"));
        var typ = Compose(NoteWith(block));
        Assert.Contains("#mitex(`\\displaystyle \\sum_{i=1}^{n} i`)", typ);
    }

    [Fact]
    public void EquationWithBacktick_UsesLeadingNewlineFence()
    {
        var block = Leaf(BlockType.Equation, "ignored", new EquationPayload("x + `a"));
        var typ = Compose(NoteWith(block));
        // A backtick in the LaTeX forces a >=3 backtick block fence with a leading newline.
        Assert.Contains("#mitex(```\n\\displaystyle x + `a\n```)", typ);
    }

    [Fact]
    public void InlineEquationAndFraction_EmitMitex()
    {
        var block = new Block
        {
            Type = BlockType.Text,
            Spans =
            [
                InlineSpan.Plain("a "),
                new EquationSpan("\\alpha"),
                new FractionSpan(1, 2)
            ]
        };
        var typ = Compose(NoteWith(block));
        Assert.Contains("#mi(`\\alpha`)", typ);
        Assert.Contains("#mi(`\\frac{1}{2}`)", typ);
        // Inline, never the block form: that would break the sentence and centre the maths.
        Assert.DoesNotContain("#mitex(", typ);
    }

    [Fact]
    public void Children_of_a_paragraph_are_emitted_after_it()
    {
        var parent = new Block
        {
            Id = "parent",
            Type = BlockType.Text,
            Spans = [new EquationSpan("aA + bB")],
            Children =
            [
                new Block { Id = "c1", Type = BlockType.Text, Order = 0, Spans = [new EquationSpan("K = 1")] },
                new Block { Id = "c2", Type = BlockType.Text, Order = 1, Spans = [new EquationSpan("K = 2")] },
            ]
        };
        var typ = Compose(NoteWith(parent));
        var first = typ.IndexOf("#mi(`aA + bB`)", StringComparison.Ordinal);
        var second = typ.IndexOf("#mi(`K = 1`)", StringComparison.Ordinal);
        var third = typ.IndexOf("#mi(`K = 2`)", StringComparison.Ordinal);
        Assert.True(first >= 0 && second > first && third > second, typ);
    }

    [Fact]
    public void Unicode_scripts_and_operators_in_an_equation_become_grouped_latex()
    {
        var block = new Block
        {
            Type = BlockType.Text,
            Spans =
            [
                new EquationSpan("Zn(OH)₂(s) ⇌ Zn²⁺(aq) + 2OH⁻(aq)"),
                new EquationSpan("4.5 · 10⁻¹⁷"),
            ]
        };
        var typ = Compose(NoteWith(block));
        Assert.Contains("#mi(`Zn(OH)_{2}(s) \\rightleftharpoons Zn^{2+}(aq) + 2OH^{-}(aq)`)", typ);
        Assert.Contains("#mi(`4.5 \\cdot 10^{-17}`)", typ);
    }

    [Fact]
    public void Latex_that_is_already_latex_is_left_alone()
    {
        var typ = Compose(NoteWith(Leaf(BlockType.Equation, "", new EquationPayload("\\frac{a^{2}}{b_{1}}"))));
        Assert.Contains("#mitex(`\\displaystyle \\frac{a^{2}}{b_{1}}`)", typ);
    }

    [Fact]
    public void SafeLinkEmitsLink_UnsafeLinkDoesNot()
    {
        var block = new Block
        {
            Type = BlockType.Text,
            Spans =
            [
                new TextSpan("open", new TextStyle(LinkUrl: "https://example.com")),
                new TextSpan("evil", new TextStyle(LinkUrl: "javascript:alert(1)"))
            ]
        };
        var typ = Compose(NoteWith(block));
        Assert.Contains("#link(\"https://example.com\")", typ);
        Assert.DoesNotContain("javascript:", typ);
        Assert.Contains("evil", typ); // still rendered, just not as a link
    }

    [Fact]
    public void EscapesMarkupMetacharacters()
    {
        var typ = Compose(NoteWith(Leaf(BlockType.Text, "a # b * c _ d [e] = f - g")));
        Assert.Contains("a \\# b \\* c \\_ d \\[e\\] \\= f \\- g", typ);
    }

    [Fact]
    public void PageBlock_PrintsResolvedTitle_NotItsOwnSpans()
    {
        var options = new NotePdfExportOptions
        {
            SubpageTitlesById = new Dictionary<string, string> { ["ref"] = "Chapter two" }
        };
        var typ = Compose(NoteWith(
            Leaf(BlockType.Page, "stale label", new PagePayload("ref")),
            Leaf(BlockType.Text, "after")), options);
        Assert.Contains("Chapter two", typ);
        Assert.Contains("after", typ);
        // The block's own spans are a cache of the title; the looked-up one wins.
        Assert.DoesNotContain("stale label", typ);
    }

    [Fact]
    public void PageBlock_UnresolvedReference_PrintsTheStandIn()
    {
        var options = new NotePdfExportOptions { MissingSubpageTitle = "Uten tittel" };
        var typ = Compose(NoteWith(Leaf(BlockType.Page, "x", new PagePayload("gone"))), options);
        Assert.Contains("Uten tittel", typ);
    }

    [Fact]
    public void RenderSubpageLinksFalse_DropsThePageRow()
    {
        var options = new NotePdfExportOptions
        {
            RenderSubpageLinks = false,
            SubpageTitlesById = new Dictionary<string, string> { ["ref"] = "Chapter two" }
        };
        var typ = Compose(NoteWith(
            Leaf(BlockType.Page, "x", new PagePayload("ref")),
            Leaf(BlockType.Text, "after")), options);
        Assert.DoesNotContain("Chapter two", typ);
        Assert.Contains("after", typ);
    }

    // === Page setup ===

    [Fact]
    public void Paper_MapsEveryKindToItsTypstName()
    {
        Assert.Contains("paper: \"a4\"", Compose(NoteWith(), new NotePdfExportOptions { Paper = NotePdfPaperKind.A4 }));
        Assert.Contains("paper: \"us-letter\"", Compose(NoteWith(), new NotePdfExportOptions { Paper = NotePdfPaperKind.Letter }));
        Assert.Contains("paper: \"us-legal\"", Compose(NoteWith(), new NotePdfExportOptions { Paper = NotePdfPaperKind.Legal }));
        Assert.Contains("paper: \"a5\"", Compose(NoteWith(), new NotePdfExportOptions { Paper = NotePdfPaperKind.A5 }));
    }

    [Fact]
    public void Landscape_FlipsTheSheetOnly()
    {
        Assert.Contains("flipped: true", Compose(NoteWith(), new NotePdfExportOptions { Landscape = true }));
        Assert.DoesNotContain("flipped:", Compose(NoteWith(), new NotePdfExportOptions { Landscape = false }));
    }

    [Fact]
    public void Margins_MatchThePresetsTheDialogAdvertises()
    {
        Assert.Contains("margin: 2cm", Compose(NoteWith(), new NotePdfExportOptions { Margin = NotePdfMarginPreset.Normal }));
        Assert.Contains("margin: 1.27cm", Compose(NoteWith(), new NotePdfExportOptions { Margin = NotePdfMarginPreset.Narrow }));
        Assert.Contains("margin: 3.18cm", Compose(NoteWith(), new NotePdfExportOptions { Margin = NotePdfMarginPreset.Wide }));
    }

    [Fact]
    public void PageNumbers_Off_EmitsNoNumbering()
    {
        var typ = Compose(NoteWith(), new NotePdfExportOptions { PageNumberAlignment = NotePdfPageNumberAlignment.None });
        Assert.DoesNotContain("numbering:", typ);
        Assert.DoesNotContain("number-align:", typ);
    }

    [Fact]
    public void PageNumbers_CountingFormsArePatterns()
    {
        var one = Compose(NoteWith(), new NotePdfExportOptions
        {
            PageNumberFormat = NotePdfPageNumberFormat.CurrentPage,
            PageNumberAlignment = NotePdfPageNumberAlignment.Left
        });
        Assert.Contains("numbering: \"1\", number-align: left", one);

        var both = Compose(NoteWith(), new NotePdfExportOptions
        {
            PageNumberFormat = NotePdfPageNumberFormat.CurrentAndTotalPages,
            PageNumberAlignment = NotePdfPageNumberAlignment.Right
        });
        Assert.Contains("numbering: \"1 / 1\", number-align: right", both);
    }

    [Fact]
    public void PageNumbers_WordedFormIsAFunction_SoLettersStayLetters()
    {
        var typ = Compose(NoteWith(), new NotePdfExportOptions
        {
            PageNumberFormat = NotePdfPageNumberFormat.PageOfTotal,
            PageNumberWordedFormat = "Side {0} av {1}"
        });
        // A pattern would count the "a" in "av" and print "Side 1 bv 2".
        Assert.Contains("numbering: (..n) => [Side #n.pos().at(0) av #n.pos().at(1)], number-align: center", typ);
    }

    [Fact]
    public void PageNumbers_WordedFormWithoutBothSlots_FallsBackToTheDefaultWording()
    {
        var typ = Compose(NoteWith(), new NotePdfExportOptions
        {
            PageNumberFormat = NotePdfPageNumberFormat.PageOfTotal,
            PageNumberWordedFormat = "page {0}"
        });
        Assert.Contains("(..n) => [Page #n.pos().at(0) of #n.pos().at(1)]", typ);
    }

    // === Masthead ===

    [Fact]
    public void Tags_RenderAsPillsTintedByLabel()
    {
        var note = new Note { Title = "T", Tags = ["physics", "physics"] };
        var typ = Compose(note);
        // Same label, same hue: the tint is derived, not assigned in order.
        var hue = typ.Split("oklch(93%, 0.055, ")[1].Split("deg")[0];
        Assert.Equal(2, typ.Split($"oklch(93%, 0.055, {hue}deg)").Length - 1);
        Assert.Contains("radius: 999pt", typ);
    }

    [Fact]
    public void Tags_GoGreyWhenColoursAreOff()
    {
        var note = new Note { Title = "T", Tags = ["physics"] };
        var typ = Compose(note, new NotePdfExportOptions { RenderColors = false });
        Assert.DoesNotContain("oklch(", typ);
        Assert.Contains("#box(fill: rgb(\"#f2f2f3\")", typ);
    }

    [Fact]
    public void Tags_AreOmittedWhenExcludedOrBlank()
    {
        var note = new Note { Title = "T", Tags = ["physics"] };
        Assert.DoesNotContain("radius: 999pt", Compose(note, new NotePdfExportOptions { IncludeTags = false }));

        var blank = new Note { Title = "T", Tags = ["   "] };
        Assert.DoesNotContain("radius: 999pt", Compose(blank));
    }

    [Fact]
    public void MastheadRule_OnlyAppearsWhenThereIsAMasthead()
    {
        const string Rule = "#line(length: 100%";
        var titled = new Note { Title = "T", Blocks = [Leaf(BlockType.Text, "body")] };
        Assert.Contains(Rule, Compose(titled));

        var tagsOnly = new Note { Title = "T", Tags = ["physics"], Blocks = [Leaf(BlockType.Text, "body")] };
        Assert.Contains(Rule, Compose(tagsOnly, new NotePdfExportOptions { IncludeNoteTitle = false }));

        var bare = new Note { Title = "T", Blocks = [Leaf(BlockType.Text, "body")] };
        Assert.DoesNotContain(Rule, Compose(bare, new NotePdfExportOptions { IncludeNoteTitle = false }));
    }

    [Fact]
    public void TwoColumn_EmitsGridWithClampedRatio()
    {
        var block = new Block
        {
            Type = BlockType.TwoColumn,
            Payload = new TwoColumnPayload(0.7),
            Children =
            [
                new Block { Type = BlockType.ColumnGroup, Order = 0, Children = [Leaf(BlockType.Text, "L")] },
                new Block { Type = BlockType.ColumnGroup, Order = 1, Children = [Leaf(BlockType.Text, "R")] }
            ]
        };
        var typ = Compose(NoteWith(block));
        Assert.Contains("#grid(columns: (0.7fr, 0.3fr), gutter: 12pt,", typ);
    }

    [Fact]
    public void UnresolvedImage_FallsBackToAltText()
    {
        var block = Leaf(BlockType.Image, "", new ImagePayload("attachment:missing", "a diagram"));
        var typ = Compose(NoteWith(block), assets: new FakeAssetResolver(null));
        Assert.Contains("\\[Image: a diagram\\]", typ);
        Assert.DoesNotContain("#image(", typ);
    }

    [Fact]
    public void ResolvedImage_EmitsRootRelativeImageCall()
    {
        var block = Leaf(BlockType.Image, "", new ImagePayload("attachment:x", "cap", 200, "center"));
        var typ = Compose(NoteWith(block), assets: new FakeAssetResolver("/assets/x.png"));
        Assert.Contains("#align(center)[#image(\"/assets/x.png\", width: 150pt)", typ);
        Assert.Contains("cap", typ);
    }

    [Fact]
    public void CroppedImage_WithAStoredWidth_EmitsAClippedFrameAtThatWidth()
    {
        var block = Leaf(BlockType.Image, "", new ImagePayload(
            "attachment:x", "", 200, "center", new ImageCrop(0.25, 0.5, 0.5, 0.25, 2)));
        var typ = Compose(NoteWith(block), assets: new FakeAssetResolver("/assets/x.png"));
        Assert.Contains(
            "#align(center)[#layout(size => { let fw = 150pt; let fh = fw / 2; "
            + "box(width: fw, height: fh, clip: true, place(top + left, dx: -0.5 * fw, dy: -2 * fh, "
            + "image(\"/assets/x.png\", width: fw / 0.5, height: fh / 0.25, fit: \"stretch\"))) })",
            typ,
            StringComparison.Ordinal);
    }

    [Fact]
    public void CroppedImage_NeverResized_TakesTheAvailableWidth()
    {
        // Typst cannot derive a height from a ratio without an absolute width, and a width of 0 is
        // what an image nobody has dragged carries, so the frame reads what `layout` hands it.
        var block = Leaf(BlockType.Image, "", new ImagePayload(
            "attachment:x", "", 0, "left", new ImageCrop(0, 0, 0.8, 0.6, 1.5)));
        var typ = Compose(NoteWith(block), assets: new FakeAssetResolver("/assets/x.png"));
        Assert.Contains(
            "#align(left)[#layout(size => { let fw = size.width; let fh = fw / 1.5; "
            + "box(width: fw, height: fh, clip: true, place(top + left, dx: -0 * fw, dy: -0 * fh, "
            + "image(\"/assets/x.png\", width: fw / 0.8, height: fh / 0.6, fit: \"stretch\"))) })",
            typ,
            StringComparison.Ordinal);
    }

    [Fact]
    public void CroppedImage_HoldsItsRatiosFinerThanAPointMeasurement()
    {
        // A window pinned to the source's far corner, at thirds. Rounded the way a length is, the
        // placed image lands short of the clip box and a sliver of page shows along two edges.
        var block = Leaf(BlockType.Image, "", new ImagePayload(
            "attachment:x", "", 400, "left", new ImageCrop(2d / 3, 2d / 3, 1d / 3, 1d / 3, 1)));
        var typ = Compose(NoteWith(block), assets: new FakeAssetResolver("/assets/x.png"));
        Assert.Contains("dx: -2 * fw, dy: -2 * fh", typ, StringComparison.Ordinal);
        Assert.Contains("width: fw / 0.333333, height: fh / 0.333333", typ, StringComparison.Ordinal);
    }

    [Fact]
    public void CroppedImage_KeepsItsCaption()
    {
        var block = Leaf(BlockType.Image, "a detail", new ImagePayload(
            "attachment:x", "a detail", 200, "center", new ImageCrop(0, 0, 0.5, 0.5, 1)));
        var typ = Compose(NoteWith(block), assets: new FakeAssetResolver("/assets/x.png"));
        Assert.Contains("fit: \"stretch\"))) })#v(4pt)#text(size: ", typ, StringComparison.Ordinal);
        Assert.Contains("a detail", typ, StringComparison.Ordinal);
    }

    [Fact]
    public void ImageWithoutACrop_EmitsThePlainImageCall()
    {
        // The frame markup is for cropped images only; every other image keeps the bytes it had.
        var block = Leaf(BlockType.Image, "", new ImagePayload("attachment:x", "", 200, "center"));
        var typ = Compose(NoteWith(block), assets: new FakeAssetResolver("/assets/x.png"));
        Assert.Contains(
            "#align(center)[#image(\"/assets/x.png\", width: 150pt)]",
            typ,
            StringComparison.Ordinal);
    }

    [Fact]
    public void RenderImagesFalse_OmitsImageAndSketch()
    {
        var options = new NotePdfExportOptions { RenderImages = false };
        var note = NoteWith(
            Leaf(BlockType.Image, "", new ImagePayload("attachment:x", "cap")),
            Leaf(BlockType.Sketch, "A -> B"));
        var typ = Compose(note, options, new FakeAssetResolver("/assets/x.png"));
        Assert.DoesNotContain("#image(", typ);
    }

    [Fact]
    public void MismatchedPayload_DoesNotRenderWrongKind()
    {
        // Block typed Equation but carrying an ImagePayload: the composer must not read the image
        // path; it falls back to spans as the LaTeX source.
        var block = new Block
        {
            Type = BlockType.Equation,
            Spans = [InlineSpan.Plain("E=mc^2")],
            Payload = new ImagePayload("attachment:should-not-appear")
        };
        var typ = Compose(NoteWith(block));
        Assert.DoesNotContain("should-not-appear", typ);
        Assert.Contains("#mitex(", typ);
    }

    // === Compile-smoke against the vendored typst binary (offline) ===

    // 1x1 RGBA PNG with a valid IDAT CRC (Typst's decoder rejects a bad CRC).
    private static readonly byte[] OnePixelPng = Convert.FromBase64String(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP4////fwAJ+wP99djxmgAAAABJRU5ErkJggg==");

    [TypstFact]
    public void KitchenSink_CompilesWithVendoredTypst()
    {
        var note = BuildKitchenSinkNote();
        var typ = Compose(note, new NotePdfExportOptions(), new FakeAssetResolver("/img.png"));

        var (exit, stderr) = NoteTypstToolchain.Compile(
            typ,
            new Dictionary<string, byte[]> { ["img.png"] = OnePixelPng });

        Assert.True(exit == 0, $"typst compile failed (exit {exit}):\n{stderr}\n\n--- source ---\n{typ}");
    }

    [TypstFact]
    public void NewPageSetup_CompilesWithVendoredTypst()
    {
        var note = new Note
        {
            Title = "Landscape legal",
            Tags = ["physics", "term 2"],
            Blocks = [Leaf(BlockType.Text, "body"), Leaf(BlockType.Page, "x", new PagePayload("ref"))]
        };
        var typ = Compose(note, new NotePdfExportOptions
        {
            Paper = NotePdfPaperKind.Legal,
            Landscape = true,
            Margin = NotePdfMarginPreset.Wide,
            PageNumberFormat = NotePdfPageNumberFormat.PageOfTotal,
            PageNumberWordedFormat = "Side {0} av {1}",
            SubpageTitlesById = new Dictionary<string, string> { ["ref"] = "Chapter two" }
        });

        var (exit, stderr) = NoteTypstToolchain.Compile(typ);
        Assert.True(exit == 0, $"typst compile failed (exit {exit}):\n{stderr}\n\n--- source ---\n{typ}");
    }

    [TypstFact]
    public void CroppedImages_CompileWithVendoredTypst()
    {
        // The clipped frame is the one piece of markup here that nests a closure, a layout query
        // and a placement, so a string assertion proves the shape and this proves it parses.
        var note = NoteWith(
            Leaf(BlockType.Image, "sized", new ImagePayload(
                "attachment:x", "sized", 200, "center", new ImageCrop(0.25, 0.5, 0.5, 0.25, 2))),
            Leaf(BlockType.Image, "unsized", new ImagePayload(
                "attachment:x", "unsized", 0, "left", new ImageCrop(0, 0, 0.8, 0.6, 1.5))));
        var typ = Compose(note, new NotePdfExportOptions(), new FakeAssetResolver("/img.png"));

        var (exit, stderr) = NoteTypstToolchain.Compile(
            typ,
            new Dictionary<string, byte[]> { ["img.png"] = OnePixelPng });

        Assert.True(exit == 0, $"typst compile failed (exit {exit}):\n{stderr}\n\n--- source ---\n{typ}");
    }

    [TypstFact]
    public void BacktickEquation_CompilesWithVendoredTypst()
    {
        var note = NoteWith(Leaf(BlockType.Equation, "ignored", new EquationPayload("\\text{a `b` c} + x")));
        var typ = Compose(note);

        var (exit, stderr) = NoteTypstToolchain.Compile(typ);
        Assert.True(exit == 0, $"typst compile failed (exit {exit}):\n{stderr}\n\n--- source ---\n{typ}");
    }

    [Fact]
    public void NestedList_EmitsChildrenInsideTheItemWithDepthMarkers()
    {
        var parent = Leaf(BlockType.BulletList, "parent");
        var child = Leaf(BlockType.NumberedList, "child");
        var deep = Leaf(BlockType.BulletList, "deep");
        child.Children = [deep];
        parent.Children = [child];

        var typ = Compose(NoteWith(parent));

        // The sub-list sits inside its parent's content block; the marker and numbering style
        // follow the depth the editor draws: dot, then letters, then a square.
        Assert.Contains(
            "#list(marker: box(baseline: -0.05em, circle(radius: 0.11em, fill: black)))[parent\n\n" +
            "#enum(start: 1, numbering: \"a.\", tight: false)[child\n\n" +
            "#list(marker: box(baseline: -0.05em, rect(width: 0.2em, height: 0.2em, fill: black)))[deep]\n\n" +
            "]\n\n" +
            "]\n\n",
            typ);
    }

    [Fact]
    public void NestedChecklist_IndentsItsChildrenByHand()
    {
        var todo = Leaf(BlockType.Checklist, "todo", new ChecklistPayload(false));
        todo.Children = [Leaf(BlockType.BulletList, "step")];

        var typ = Compose(NoteWith(todo));

        Assert.Contains(
            "[todo])\n\n#pad(left: 1.5em)[\n\n" +
            "#list(marker: box(baseline: -0.05em, circle(radius: 0.11em, stroke: 0.6pt + black)))[step]\n\n" +
            "]\n\n",
            typ);
    }

    [Fact]
    public void FlatList_OutputIsUnchangedByNesting()
    {
        // No children, no extra bytes: every existing note's list renders as before.
        var typ = Compose(NoteWith(Leaf(BlockType.BulletList, "point"), Leaf(BlockType.NumberedList, "one")));
        Assert.Contains("#list(marker: box(baseline: -0.05em, circle(radius: 0.11em, fill: black)))[point]\n\n", typ);
        Assert.Contains("#enum(start: 1, tight: false)[one]\n\n", typ);
    }

    [TypstFact]
    public void NestedLists_CompileWithVendoredTypst()
    {
        var bullet = Leaf(BlockType.BulletList, "bullet");
        var numbered = Leaf(BlockType.NumberedList, "numbered");
        var deeper = Leaf(BlockType.NumberedList, "deeper");
        var deepest = Leaf(BlockType.BulletList, "deepest");
        var todo = Leaf(BlockType.Checklist, "todo", new ChecklistPayload(true));
        deeper.Children = [deepest, Leaf(BlockType.Text, "a nested paragraph")];
        numbered.Children = [deeper];
        todo.Children = [Leaf(BlockType.Checklist, "sub-task", new ChecklistPayload(false))];
        bullet.Children = [numbered, todo];

        var typ = Compose(NoteWith(bullet, Leaf(BlockType.Text, "after")));

        var (exit, stderr) = NoteTypstToolchain.Compile(typ);
        Assert.True(exit == 0, $"typst compile failed (exit {exit}):\n{stderr}\n\n--- source ---\n{typ}");
    }

    private static Note BuildKitchenSinkNote()
    {
        var numbered = Leaf(BlockType.NumberedList, "second");

        return new Note
        {
            Title = "Kitchen Sink # & <all> blocks",
            Blocks =
            [
                Leaf(BlockType.Heading1, "Heading one"),
                Leaf(BlockType.Heading2, "Heading two"),
                Leaf(BlockType.Heading3, "Heading three"),
                Leaf(BlockType.Heading4, "Heading four"),
                new Block
                {
                    Type = BlockType.Text,
                    Spans =
                    [
                        new TextSpan("Rich ", TextStyle.Default),
                        new TextSpan("bold", new TextStyle(Bold: true)),
                        new TextSpan(" ", TextStyle.Default),
                        new TextSpan("italic", new TextStyle(Italic: true)),
                        new TextSpan(" ", TextStyle.Default),
                        new TextSpan("code()", new TextStyle(Code: true)),
                        new TextSpan(" ", TextStyle.Default),
                        new TextSpan("link", new TextStyle(LinkUrl: "https://example.com")),
                        new TextSpan(" with a fraction ", TextStyle.Default),
                        new FractionSpan(3, 4),
                        new TextSpan(" and inline math ", TextStyle.Default),
                        new EquationSpan("\\alpha^2 + \\beta")
                    ]
                },
                Leaf(BlockType.BulletList, "bullet with special # * chars"),
                numbered,
                Leaf(BlockType.Checklist, "checked", new ChecklistPayload(true)),
                Leaf(BlockType.Quote, "a quotation"),
                Leaf(BlockType.Code, "unused", new CodePayload("python", "def f(x):\n    return \"x\\t\" + x")),
                new Block { Type = BlockType.Divider },
                Leaf(BlockType.Equation, "ignored", new EquationPayload("\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}")),
                Leaf(BlockType.Image, "", new ImagePayload("attachment:x", "an image caption", 120, "center")),
                Leaf(BlockType.Sketch, "A -> B"),
                new Block
                {
                    Type = BlockType.TwoColumn,
                    Payload = new TwoColumnPayload(0.6),
                    Children =
                    [
                        new Block { Type = BlockType.ColumnGroup, Order = 0, Children = [Leaf(BlockType.Text, "left column")] },
                        new Block { Type = BlockType.ColumnGroup, Order = 1, Children = [Leaf(BlockType.Text, "right column")] }
                    ]
                },
                Leaf(BlockType.Page, "should be skipped", new PagePayload("ref"))
            ]
        };
    }

    // === Header ===

    private const string HeaderText = "text(size: 9pt, fill: rgb(\"#6b6b6b\"))";

    private static NotePdfExportOptions WithHeader(bool skipFirstPage, params (NotePdfHeaderPosition At, string Text)[] fields) => new()
    {
        Header = new NotePdfHeader([.. fields.Select(f => new NotePdfHeaderField(f.At, f.Text))], skipFirstPage)
    };

    [Fact]
    public void Header_NoFields_LeavesTheDocumentUnchanged()
    {
        Assert.Equal(Compose(NoteWith()), Compose(NoteWith(), WithHeader(false)));
        Assert.DoesNotContain("header:", Compose(NoteWith(), WithHeader(true)));
    }

    [Theory]
    [InlineData(NotePdfHeaderPosition.Left, "[Draft], " + HeaderText + "[], " + HeaderText + "[])")]
    [InlineData(NotePdfHeaderPosition.Center, "[], " + HeaderText + "[Draft], " + HeaderText + "[])")]
    [InlineData(NotePdfHeaderPosition.Right, "[], " + HeaderText + "[], " + HeaderText + "[Draft])")]
    public void Header_OneField_FillsItsColumn(NotePdfHeaderPosition at, string tail)
    {
        var typ = Compose(NoteWith(), WithHeader(false, (at, "Draft")));
        Assert.Contains("header: context grid(columns: (1fr, 1fr, 1fr), align: (left, center, right), ", typ);
        Assert.Contains(tail, typ);
        Assert.DoesNotContain("counter(page)", typ);
    }

    [Fact]
    public void Header_AllThree_PrintInSmallGreyText()
    {
        var typ = Compose(NoteWith(), WithHeader(false,
            (NotePdfHeaderPosition.Left, "A"), (NotePdfHeaderPosition.Center, "B"), (NotePdfHeaderPosition.Right, "C")));
        Assert.Contains(HeaderText + "[A], " + HeaderText + "[B], " + HeaderText + "[C])", typ);
    }

    [Fact]
    public void Header_EscapesMarkupCharacters()
    {
        var typ = Compose(NoteWith(), WithHeader(false, (NotePdfHeaderPosition.Left, @"#a [b] *c* $d \e")));
        Assert.Contains(@"[\#a \[b\] \*c\* \$d \\e]", typ);
    }

    [Fact]
    public void Header_SkipFirstPage_HidesItOnPageOne()
    {
        var typ = Compose(NoteWith(), WithHeader(true, (NotePdfHeaderPosition.Left, "A")));
        Assert.Contains("header: context if counter(page).get().first() > 1 { grid(", typ);
    }
}
