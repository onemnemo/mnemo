using System.Text;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Notes.Pdf;

namespace Mnemo.Infrastructure.Tests;

public sealed class TypstNotePdfExportServiceTests
{
    private const string OnePixelPngBase64 =
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP4////fwAJ+wP99djxmgAAAABJRU5ErkJggg==";

    private static TypstBinaryProvider SourceTreeProvider()
    {
        var runtimeRoot = Path.GetDirectoryName(NoteTypstToolchain.PackagePath!)!;
        return new TypstBinaryProvider(runtimeRoot);
    }

    private static TypstNotePdfExportService Service()
        => new(new TypstCompiler(SourceTreeProvider()));

    private static Note NoteWith(params Block[] blocks) => new() { Title = "Export Test", Blocks = blocks.ToList() };

    private static Block Leaf(BlockType type, string text, BlockPayload? payload = null) => new()
    {
        Id = type + "-id",
        Type = type,
        Spans = [InlineSpan.Plain(text)],
        Payload = payload ?? new EmptyPayload()
    };

    private static bool IsPdf(byte[] bytes) =>
        bytes.Length > 4 && bytes[0] == '%' && bytes[1] == 'P' && bytes[2] == 'D' && bytes[3] == 'F';

    private static bool IsPng(byte[] bytes) =>
        bytes.Length > 8 && bytes[0] == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47;

    [TypstFact]
    public async Task GeneratePdfAsync_ProducesValidPdf()
    {
        var note = NoteWith(
            Leaf(BlockType.Heading1, "Chapter"),
            Leaf(BlockType.Text, "A paragraph with an equation."),
            Leaf(BlockType.Equation, "ignored", new EquationPayload("\\int_0^1 x^2\\,dx = \\frac{1}{3}")),
            Leaf(BlockType.BulletList, "a point"),
            Leaf(BlockType.Code, "ignored", new CodePayload("python", "print(\"hi\")")));

        var bytes = await Service().GeneratePdfAsync(note, new NotePdfExportOptions());

        Assert.True(IsPdf(bytes), "Expected a PDF stream.");
        Assert.True(bytes.Length > 500, "PDF looks implausibly small.");
    }

    [TypstFact]
    public async Task WideTable_WithALongValue_Compiles()
    {
        Block Cell(string text, int order) => new() { Type = BlockType.TableCell, Order = order, Payload = new TableCellPayload(), Spans = [InlineSpan.Plain(text)] };
        Block Row(int order, string text) => new() { Type = BlockType.TableRow, Order = order, Children = Enumerable.Range(0, 13).Select(i => Cell(i == 12 ? text : "a", i)).ToList() };
        Block Table(string text) => new() { Type = BlockType.Table, Payload = new TablePayload([], [true], []), Children = [Row(0, "Edited"), Row(1, text)] };

        var pages = await Service().GeneratePreviewPngPagesAsync(NoteWith(Table("2026-12-22T17:03:15.0000000+00:00")), new NotePdfExportOptions());

        Assert.True(IsPng(Assert.Single(pages)));
    }

    [TypstFact]
    public async Task GeneratePreviewPngPagesAsync_ReturnsPngPerPage()
    {
        var note = NoteWith(
            Leaf(BlockType.Heading1, "Preview"),
            Leaf(BlockType.Text, "Some body copy for a preview render."));

        var pages = await Service().GeneratePreviewPngPagesAsync(note, new NotePdfExportOptions { PreviewRasterDpi = 96 });

        Assert.NotEmpty(pages);
        Assert.All(pages, page => Assert.True(IsPng(page), "Every preview page should be a PNG."));
    }

    [TypstFact]
    public async Task GeneratePdfAsync_EmbedsStagedImage()
    {
        var imgPath = Path.Combine(Path.GetTempPath(), "mnemo-img-" + Guid.NewGuid().ToString("N") + ".png");
        await File.WriteAllBytesAsync(imgPath, Convert.FromBase64String(OnePixelPngBase64));
        try
        {
            var note = NoteWith(
                Leaf(BlockType.Text, "Above the image."),
                Leaf(BlockType.Image, "", new ImagePayload(Path: imgPath, Alt: "one pixel", Width: 64)));

            var bytes = await Service().GeneratePdfAsync(note, new NotePdfExportOptions());

            Assert.True(IsPdf(bytes), "A note with an image should still compile to a PDF.");
        }
        finally
        {
            try { File.Delete(imgPath); } catch { /* best effort */ }
        }
    }

    [TypstFact]
    public async Task GeneratePdfAsync_MissingImagePath_DoesNotFailDocument()
    {
        var note = NoteWith(
            Leaf(BlockType.Text, "Body."),
            Leaf(BlockType.Image, "", new ImagePayload(Path: "Z:/does/not/exist.png", Alt: "gone", Width: 40)));

        var bytes = await Service().GeneratePdfAsync(note, new NotePdfExportOptions());
        Assert.True(IsPdf(bytes));
    }

    [TypstFact]
    public async Task GeneratePdfAsync_HonorsCancellation()
    {
        using var cts = new CancellationTokenSource();
        cts.Cancel();

        var note = NoteWith(Leaf(BlockType.Text, "never compiled"));

        await Assert.ThrowsAnyAsync<OperationCanceledException>(
            () => Service().GeneratePdfAsync(note, new NotePdfExportOptions(), cts.Token));
    }

    [TypstFact]
    public async Task Compiler_InvalidSource_ThrowsWithStdErr()
    {
        var compiler = new TypstCompiler(SourceTreeProvider());
        var workDir = Path.Combine(Path.GetTempPath(), "mnemo-typst-badsrc-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(workDir);
        try
        {
            var ex = await Assert.ThrowsAsync<TypstCompileException>(
                () => compiler.CompilePdfAsync("#box(", workDir));
            Assert.False(string.IsNullOrWhiteSpace(ex.StdErr), "The compile error should carry Typst's stderr.");
        }
        finally
        {
            try { Directory.Delete(workDir, recursive: true); } catch { /* best effort */ }
        }
    }

    [Fact]
    public void BinaryProvider_BogusRoot_ThrowsToolchainUnavailable()
    {
        var provider = new TypstBinaryProvider(Path.Combine(Path.GetTempPath(), "no-such-typst-" + Guid.NewGuid().ToString("N")));
        Assert.False(provider.IsAvailable);
        Assert.Throws<TypstToolchainUnavailableException>(() => provider.ResolveBinaryPath());
    }

    [TypstFact]
    public void BinaryProvider_SourceTree_IsAvailable()
    {
        var provider = SourceTreeProvider();
        Assert.True(provider.IsPackageAvailable);
        Assert.True(provider.IsBinaryAvailable);
        Assert.True(File.Exists(provider.ResolveBinaryPath()));
    }
}
