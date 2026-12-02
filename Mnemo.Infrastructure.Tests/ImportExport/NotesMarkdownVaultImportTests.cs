using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Mnemo.Core.Enums;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.ImportExport;
using Mnemo.Infrastructure.Services.Notes.Markdown;

namespace Mnemo.Infrastructure.Tests.ImportExport;

public sealed class NotesMarkdownVaultImportTests
{
    private static readonly byte[] Png = Convert.FromBase64String(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==");

    private static VaultImageIndex Index(params string[] paths) => new(paths.Select(path => (path, "file:" + path)));

    [Theory]
    [InlineData("Vault/Notes", "cell.png", "Vault/Notes/cell.png")]
    [InlineData("Vault/Notes", "../attachments/my%20cell.png", "Vault/attachments/my cell.png")]
    [InlineData("Vault/Notes", "attachments/my cell.png", "Vault/attachments/my cell.png")]
    [InlineData("Vault/Notes", "MY CELL.PNG", "Vault/attachments/my cell.png")]
    [InlineData("Vault/Other", "cell.png", "Vault/cell.png")]
    [InlineData("Vault/Other", "Notes/cell.png", "Vault/Notes/cell.png")]
    [InlineData("Vault", "deep/only.png", "Vault/a/deep/only.png")]
    public void ALinkIsTriedBesideTheNoteThenAcrossTheFolder(string folder, string link, string expected)
    {
        var index = Index("Vault/cell.png", "Vault/Notes/cell.png", "Vault/attachments/my cell.png", "Vault/a/deep/only.png");

        Assert.Equal("file:" + expected, index.Find(folder, link));
    }

    [Theory]
    [InlineData("../../Other/secret.png")]
    [InlineData("C:/Users/someone/secret.png")]
    [InlineData("file:///etc/secret.png")]
    [InlineData("nowhere.png")]
    public void ALinkNeverLeavesThePickedFolder(string link)
    {
        var index = Index("Vault/a.png", "Other/secret.png");

        Assert.Null(index.Find("Vault/Notes", link));
    }

    private static async Task<List<Block>> ReadAsync(string markdown, bool vault = true) =>
        await NoteBlockMarkdownConverter.DeserializeWithEmbedsAsync(
            markdown,
            embed => Task.FromResult<string?>(embed.Target.Contains("gone") ? null : "stored-" + Path.GetFileName(embed.Target)),
            vault);

    private static string Shape(IEnumerable<Block> blocks) => string.Join(" / ", blocks.Select(block =>
        block.Payload is ImagePayload image
            ? $"Image({image.Path},{image.Alt},{image.Width})"
            : $"{block.Type}({string.Concat(block.Spans.OfType<TextSpan>().Select(span => span.Text))})"));

    [Theory]
    [InlineData("![[cell.png]]", "Image(stored-cell.png,,0)")]
    [InlineData("![[img/my cell.png|300]]", "Image(stored-my cell.png,,300)")]
    [InlineData("![[cell.png|300x200]]", "Image(stored-cell.png,,300)")]
    [InlineData("![A cell](img/cell%20(1).png \"title\")", "Image(stored-cell%20(1).png,A cell,0)")]
    [InlineData("![A cell|120](<img/a cell.png>)", "Image(stored-a cell.png,A cell,120)")]
    [InlineData("- ![[cell.png]]", "Image(stored-cell.png,,0)")]
    [InlineData("Before ![[cell.png]] after", "Text(Before cell.png after) / Image(stored-cell.png,,0)")]
    [InlineData("- see ![[cell.png]]", "BulletList(see cell.png) / Image(stored-cell.png,,0)")]
    [InlineData("![[a.png]] ![[b.png]]", "Image(stored-a.png,,0) / Image(stored-b.png,,0)")]
    [InlineData("![[gone.png|300]]", "Text(![[gone.png|300]])")]
    [InlineData("![x](img/gone.png)", "Text(![x](img/gone.png))")]
    [InlineData("> ![[cell.png]]", "Image(stored-cell.png,,0)")]
    [InlineData("> one\n> ![[cell.png]]\n> two", "Quote(one\ntwo) / Image(stored-cell.png,,0)")]
    [InlineData("![[Other note]]", "Text(![[Other note]])")]
    [InlineData("![web](https://example.com/a.png)", "Image(https://example.com/a.png,web,0)")]
    [InlineData("![1. first](x.png) is shown", "Text(1. first is shown) / Image(stored-x.png,1. first,0)")]
    [InlineData("- ![# one](x.png) here", "BulletList(# one here) / Image(stored-x.png,# one,0)")]
    [InlineData("Text \\![[x.png]]", "Text(Text ![[x.png]])")]
    public async Task ImageReferencesBecomeImageBlocksOrStayVisible(string markdown, string expected)
    {
        Assert.Equal(expected, Shape(await ReadAsync(markdown)));
    }

    [Theory]
    [InlineData("See [[Cell biology]].", "See Cell biology.")]
    [InlineData("See [[bio/Cells|the cells]].", "See the cells.")]
    [InlineData("See [[Cells#Membrane]].", "See Cells > Membrane.")]
    [InlineData("[[1. Intro]]", "1. Intro")]
    [InlineData("A [[1]](https://example.com) link", "A [1] link")]
    public async Task WikiLinksInAFolderBecomeTheirLabel(string markdown, string expected)
    {
        var block = Assert.Single(await ReadAsync(markdown));

        Assert.Equal(BlockType.Text, block.Type);
        Assert.Equal(expected, string.Concat(block.Spans.OfType<TextSpan>().Select(span => span.Text)));
    }

    [Theory]
    [InlineData("```\n![[cell.png]] [[Note]]\n```")]
    [InlineData("> ```\n> ![[cell.png]]\n> ```")]
    [InlineData("`![[cell.png]] [[Note]]`")]
    [InlineData("$$\n[[Note]]\n$$")]
    [InlineData("[[page:abc]]")]
    public async Task CodeMathAndPageReferencesAreLeftAlone(string markdown)
    {
        Assert.Equal(Shape(NoteBlockMarkdownConverter.Deserialize(markdown)), Shape(await ReadAsync(markdown)));
    }

    [Fact]
    public async Task AnImageWaitsForTheEndOfAWrappedParagraphAndATable()
    {
        var blocks = await ReadAsync("A ![[a.png]] wrapped\nsentence.\n\n| x |\n| - |\n| ![[b.png\\|200]] |\n| y |");

        Assert.Equal(
            [BlockType.Text, BlockType.Image, BlockType.Table, BlockType.Image],
            blocks.Select(block => block.Type));
        Assert.Equal(3, blocks[2].Children!.Count);
        Assert.Equal(200, Assert.IsType<ImagePayload>(blocks[3].Payload).Width);
    }

    [Theory]
    [InlineData("- parent\n  - ![[x.png]]\n  - child\n- sibling")]
    [InlineData("- parent\n  - see ![[x.png]] here\n\n  - child\n- sibling")]
    [InlineData("- parent\n    ![[x.png]]\n  - child\n- sibling")]
    public async Task AnImageInAListWaitsForTheEndOfTheList(string markdown)
    {
        var blocks = await ReadAsync(markdown);

        Assert.Equal([BlockType.BulletList, BlockType.BulletList, BlockType.Image], blocks.Select(block => block.Type));
        Assert.Contains(blocks[0].Children!, child => child.Spans.OfType<TextSpan>().Any(span => span.Text == "child"));
    }

    [Theory]
    [InlineData("- ![[x.png]]\n  ```\n  code")]
    [InlineData("> ![[x.png]]\n> ```\n> code")]
    [InlineData("> ```\n> code\n\n![[x.png]]")]
    public async Task AnUnclosedFenceNeverSwallowsAnImage(string markdown)
    {
        var blocks = await ReadAsync(markdown);

        Assert.Equal("stored-x.png", Assert.Single(blocks.Select(block => block.Payload).OfType<ImagePayload>()).Path);
        Assert.DoesNotContain(blocks, block => block.Spans.OfType<TextSpan>().Any(span => span.Text.Contains("mnemo-embed")));
    }

    [Fact]
    public async Task AMissingImageInATableCellShowsNoStrayBackslash()
    {
        var table = Assert.Single(await ReadAsync("| a |\n| - |\n| ![[gone.png\\|300]] |"));

        var cell = table.Children![1].Children![0];
        Assert.Equal("![[gone.png|300]]", string.Concat(cell.Spans.OfType<TextSpan>().Select(span => span.Text)));
    }

    [Fact]
    public async Task AFolderImportStoresEachImageOnceAndCountsTheMissingOnes()
    {
        await using var harness = await NotesMarkdownImportHarness.CreateAsync();
        var first = await harness.FileAsync("staged-a.png", string.Empty);
        var copy = await harness.FileAsync("staged-b.png", string.Empty);
        await File.WriteAllBytesAsync(first, Png);
        await File.WriteAllBytesAsync(copy, Png);
        var file = await harness.FileAsync("Cells.md", "![[cell.png]]\n\n![](../other/cell.png)\n\n![[lost.png]]\n\n![](lost.png)");

        var result = await ImportAsync(harness, file, "Vault/bio", new VaultImageIndex(
            [("Vault/bio/cell.png", first), ("Vault/other/cell.png", copy)]));

        Assert.True(result.Success);
        var warning = Assert.Single(result.Warnings);
        Assert.Equal("MarkdownImagesMissing", warning.Key);
        Assert.Equal(1, warning.Count);
        var note = Assert.Single(await harness.Notes.GetAllNotesAsync());
        var paths = note.Blocks!.Select(block => block.Payload).OfType<ImagePayload>().Select(image => image.Path).ToList();
        Assert.Equal(2, paths.Count);
        Assert.Equal(paths[0], paths[1]);
        Assert.Single(Directory.GetFiles(harness.Images.Directory));
        Assert.NotNull(harness.Images.Locate(paths[0]));
        Assert.Contains(note.Blocks!, block => block.Spans.OfType<TextSpan>().Any(span => span.Text.Contains("![[lost.png]]")));
    }

    [Fact]
    public async Task AFileThatIsNotAnImageIsReportedRatherThanStored()
    {
        await using var harness = await NotesMarkdownImportHarness.CreateAsync();
        var fake = await harness.FileAsync("staged.png", "not an image");
        var file = await harness.FileAsync("Cells.md", "![[cell.png]]");

        var result = await ImportAsync(harness, file, "Vault", new VaultImageIndex([("Vault/cell.png", fake)]));

        Assert.Equal(1, Assert.Single(result.Warnings).Count);
        var block = Assert.Single(Assert.Single(await harness.Notes.GetAllNotesAsync()).Blocks!);
        Assert.Equal(BlockType.Text, block.Type);
    }

    private static Task<ImportExportResult> ImportAsync(
        NotesMarkdownImportHarness harness,
        string filePath,
        string folder,
        VaultImageIndex images)
    {
        var request = new ImportExportRequest { ContentType = "notes", FormatId = "notes.markdown", FilePath = filePath };
        request.Options[ImportExportOptionKeys.ConflictPolicy] = ImportConflictPolicy.KeepBoth;
        request.Options[ImportExportOptionKeys.SourceFolder] = folder;
        request.Options[ImportExportOptionKeys.VaultImages] = images;
        return harness.Adapter().ImportAsync(request);
    }
}
