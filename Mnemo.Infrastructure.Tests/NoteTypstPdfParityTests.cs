using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Notes.Pdf;

namespace Mnemo.Infrastructure.Tests;

public sealed class NoteTypstPdfParityTests
{
    private static string Compose(Note note, NotePdfExportOptions? options = null) =>
        NoteTypstDocumentComposer.Compose(note, options ?? new NotePdfExportOptions(), null);

    private static Note NoteWith(params Block[] blocks) => new() { Title = "T", Blocks = blocks.ToList() };

    private static Block Leaf(BlockType type, string text, BlockPayload? payload = null) => new()
    {
        Type = type,
        Spans = [InlineSpan.Plain(text)],
        Payload = payload ?? new EmptyPayload()
    };

    [Fact]
    public void Callout_prints_its_emoji_beside_the_text()
    {
        var typ = Compose(NoteWith(Leaf(BlockType.Callout, "remember", new CalloutPayload("💡", "note"))), WithEmoji);
        Assert.Contains("#grid(columns: (auto, 1fr), column-gutter: 0.6em, [💡], [remember])", typ);
    }

    private static readonly NotePdfExportOptions WithEmoji = new() { EmojiFontAvailable = true };

    [Fact]
    public void Callout_without_an_emoji_keeps_the_plain_body()
    {
        var typ = Compose(NoteWith(Leaf(BlockType.Callout, "remember", new CalloutPayload("", "note"))), WithEmoji);
        Assert.DoesNotContain("#grid(", typ);
        Assert.Contains("[remember]", typ);
    }

    [Fact]
    public void Callout_drops_the_emoji_unless_a_font_is_staged()
    {
        var typ = Compose(NoteWith(Leaf(BlockType.Callout, "remember", new CalloutPayload("💡", "note"))));
        Assert.DoesNotContain("💡", typ);
        Assert.False(TypstCompiler.UsesCalloutEmoji(typ));
    }

    [Fact]
    public void Only_a_source_with_a_callout_emoji_asks_for_the_emoji_font()
    {
        var withEmoji = Compose(NoteWith(Leaf(BlockType.Callout, "remember", new CalloutPayload("💡", "note"))), WithEmoji);
        var plain = Compose(NoteWith(Leaf(BlockType.Text, "💡 in a paragraph"), Leaf(BlockType.Callout, "x", new CalloutPayload("", "note"))), WithEmoji);
        Assert.True(TypstCompiler.UsesCalloutEmoji(withEmoji));
        Assert.False(TypstCompiler.UsesCalloutEmoji(plain));
    }

    [Fact]
    public void A_hostile_emoji_stays_inside_its_cell()
    {
        var typ = Compose(NoteWith(Leaf(BlockType.Callout, "body", new CalloutPayload("]#panic()[", "note"))), WithEmoji);
        Assert.Contains("[\\]\\#panic()\\[], [body])", typ);
    }

    [Fact]
    public void The_font_is_copied_once_and_reused()
    {
        var root = Path.Combine(Path.GetTempPath(), "mnemo-emoji-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try
        {
            var source = Path.Combine(root, "emoji.ttf");
            File.WriteAllBytes(source, [1, 2, 3, 4]);
            var cache = Path.Combine(root, "cache");

            Assert.Equal(cache, NoteTypstEmojiFont.Stage(source, cache));
            var copy = Path.Combine(cache, "emoji.ttf");
            var stamp = new DateTime(2020, 1, 1, 0, 0, 0, DateTimeKind.Utc);
            File.SetLastWriteTimeUtc(copy, stamp);

            Assert.Equal(cache, NoteTypstEmojiFont.Stage(source, cache));
            Assert.Equal(stamp, File.GetLastWriteTimeUtc(copy));
            Assert.Null(NoteTypstEmojiFont.Stage(null, cache));
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    private static Block Cell(string text, string fill, int order) => new()
    {
        Type = BlockType.TableCell,
        Order = order,
        Spans = [InlineSpan.Plain(text)],
        Payload = new TableCellPayload(fill)
    };

    private static Block TableOf(bool[] headerRows, params Block[][] rows) => new()
    {
        Type = BlockType.Table,
        Payload = new TablePayload([], headerRows, [false, false]),
        Children = rows.Select((cells, i) => new Block { Type = BlockType.TableRow, Order = i, Children = cells.ToList() }).ToList()
    };

    [Fact]
    public void Table_cell_tints_print_in_the_editors_pale_colours()
    {
        var typ = Compose(NoteWith(TableOf([false, false], [Cell("a", "red", 0), Cell("b", "", 1)], [Cell("c", "", 0), Cell("d", "blue", 1)])));
        var red = NotePdfSwatches.OklchToHex("oklch(0.972 0.026 22)");
        var blue = NotePdfSwatches.OklchToHex("oklch(0.972 0.026 258)");
        Assert.Contains($"#let tints = (rgb(\"{red}\"), none, none, rgb(\"{blue}\"), )\n#table(", typ);
        Assert.Contains("let tint = tints.at(row * 2 + column)", typ);
    }

    [Fact]
    public void Table_with_many_columns_prints_smaller_and_breaks_words_that_do_not_fit()
    {
        var cells = Enumerable.Range(0, 12).Select(i => Cell(i == 0 ? "2026-12-22T17:03:15Z" : "ab", "", i)).ToArray();
        var typ = Compose(NoteWith(TableOf([false], cells)));

        Assert.Contains("#set text(size: 0.6em)\n#table(", typ);
        Assert.Equal(1, typ.Split("sym.zws").Length - 1);
    }

    [Fact]
    public void Table_with_few_columns_and_short_words_prints_as_before()
    {
        var typ = Compose(NoteWith(TableOf([false], [Cell("respiration", "", 0), Cell("b", "", 1)])));

        Assert.DoesNotContain("sym.zws", typ);
        Assert.Contains("inset: 6pt", typ);
    }

    [Fact]
    public void Untinted_table_has_no_tint_machinery()
    {
        var typ = Compose(NoteWith(TableOf([true], [Cell("a", "", 0), Cell("b", "", 1)])));
        Assert.DoesNotContain("tints", typ);
        Assert.Contains("fill: (column, row) => if (true,).at(row) or (false, false).at(column) { rgb(\"#f2f2f2\") } else { none },", typ);
    }

    [Theory]
    [InlineData("var(--x)")]
    [InlineData("mauve")]
    [InlineData("red\"), panic(")]
    public void An_unknown_cell_fill_prints_untinted(string fill)
    {
        var typ = Compose(NoteWith(TableOf([false], [Cell("a", fill, 0), Cell("b", "", 1)])));
        Assert.DoesNotContain("tints", typ);
        Assert.DoesNotContain(fill, typ);
    }

    [Fact]
    public void Table_cell_tints_drop_out_when_colours_are_off()
    {
        var typ = Compose(
            NoteWith(TableOf([false], [Cell("a", "red", 0), Cell("b", "green", 1)])),
            new NotePdfExportOptions { RenderColors = false });
        Assert.DoesNotContain("tints", typ);
    }

    [Fact]
    public void Table_header_cells_are_bold()
    {
        var typ = Compose(NoteWith(TableOf([true, false], [Cell("head", "", 0), Cell("head2", "", 1)], [Cell("body", "", 0), Cell("body2", "", 1)])));
        Assert.Contains("[#text(weight: 600)[head]],", typ);
        Assert.Contains("[body],", typ);
    }

    [TypstFact]
    public void Tinted_table_compiles_with_vendored_typst()
    {
        var typ = Compose(NoteWith(TableOf([true], [Cell("a", "red", 0), Cell("b", "", 1)], [Cell("c", "grey", 0), Cell("d", "pink", 1)])));
        var (exit, stderr) = NoteTypstToolchain.Compile(typ);
        Assert.True(exit == 0, $"typst compile failed (exit {exit}):\n{stderr}\n\n--- source ---\n{typ}");
    }

    private static Block CodeOf(string language, bool numbers = false) =>
        Leaf(BlockType.Code, "x", new CodePayload(language, "int a = 1;", false, numbers));

    [Theory]
    [InlineData("csharp", "cs")]
    [InlineData("objectivec", "m")]
    [InlineData("python", "python")]
    [InlineData("TypeScript", "typescript")]
    public void Code_passes_the_name_typst_knows(string stored, string expected)
    {
        var typ = Compose(NoteWith(CodeOf(stored)));
        Assert.Contains($"block: true, lang: \"{expected}\")", typ);
    }

    [Theory]
    [InlineData("text")]
    [InlineData("")]
    public void Plain_text_code_names_no_language(string stored)
    {
        Assert.DoesNotContain("lang:", Compose(NoteWith(CodeOf(stored))));
    }

    [Fact]
    public void Code_prints_plain_when_colours_are_off()
    {
        var typ = Compose(NoteWith(CodeOf("csharp")), new NotePdfExportOptions { RenderColors = false });
        Assert.DoesNotContain("lang:", typ);
    }

    [Fact]
    public void Hostile_code_and_language_stay_inside_their_strings()
    {
        var block = Leaf(BlockType.Code, "x", new CodePayload("c\"), panic(\"", "say \"hi\" \\ `tick`"));
        var typ = Compose(NoteWith(block));
        Assert.Contains("#raw(\"say \\\"hi\\\" \\\\ `tick`\", block: true, lang: \"c\\\"), panic(\\\"\")", typ);
    }

    [TypstFact]
    public void Hostile_code_compiles_with_vendored_typst()
    {
        var block = Leaf(BlockType.Code, "x", new CodePayload("c\"), panic(\"", "say \"hi\" \\ `tick`"));
        var (exit, stderr) = NoteTypstToolchain.Compile(Compose(NoteWith(block)));
        Assert.True(exit == 0, $"typst compile failed (exit {exit}):\n{stderr}");
    }

    [Fact]
    public void Code_prints_without_ligatures()
    {
        Assert.Contains("#show raw: set text(font: (\"Geist Mono\", \"DejaVu Sans Mono\"), ligatures: false)", Compose(NoteWith(CodeOf("csharp"))));
    }

    [Fact]
    public void Code_numbers_its_lines_only_when_asked()
    {
        Assert.Contains("#show raw.line:", Compose(NoteWith(CodeOf("csharp", numbers: true))));
        Assert.DoesNotContain("#show raw.line:", Compose(NoteWith(CodeOf("csharp"))));
    }

    [TypstFact]
    public void Numbered_code_compiles_with_vendored_typst()
    {
        var typ = Compose(NoteWith(CodeOf("csharp", numbers: true)));
        var (exit, stderr) = NoteTypstToolchain.Compile(typ);
        Assert.True(exit == 0, $"typst compile failed (exit {exit}):\n{stderr}\n\n--- source ---\n{typ}");
    }

    private static Block EquationBlock() => Leaf(BlockType.Equation, "x", new EquationPayload("E = mc^2"));

    [Fact]
    public void Block_equations_centre_by_default()
    {
        Assert.Contains("#block(width: 100%)[#mitex(", Compose(NoteWith(EquationBlock())));
    }

    [Fact]
    public void Block_equations_sit_left_when_the_setting_says_so()
    {
        var typ = Compose(NoteWith(EquationBlock()), new NotePdfExportOptions { EquationAlignment = NotePdfEquationAlignment.Left });
        Assert.Contains("#block[#mitex(", typ);
        Assert.DoesNotContain("#block(width: 100%)[#mitex(", typ);
    }

    [Fact]
    public void Inline_equations_are_not_aligned()
    {
        var typ = Compose(NoteWith(new Block { Type = BlockType.Text, Spans = [new EquationSpan("x")] }));
        Assert.DoesNotContain("#block(width: 100%)[#mitex(", typ);
    }
}
