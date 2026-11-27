using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

/// <summary>An SVG in an Anki package is kept as an SVG, cleaned on the way in.</summary>
[Collection(AnkiPackageFixture.TestCollection)]
public sealed class FlashcardAnkiSvgTests
{
    private static readonly AnkiFixtureCard Note = new("Maps", "Where is it? <img src=\"map.svg\">", "Here");

    [Fact]
    public async Task Import_SvgWithScriptsAndLinks_IsStoredWithOnlyTheDrawing()
    {
        var run = await AnkiImportKit.ImportAsync(
            [Note], new Dictionary<string, byte[]> { ["map.svg"] = Encoding.UTF8.GetBytes(SvgSanitizerTests.Hostile) });

        var attachment = Assert.Single(Assert.Single(run.Cards).Attachments);
        Assert.Equal("map.svg", attachment.DisplayName);
        Assert.EndsWith(".svg", attachment.FilePath);
        var stored = Encoding.UTF8.GetString(await File.ReadAllBytesAsync(attachment.FilePath));
        foreach (var payload in SvgSanitizerTests.Payloads)
            Assert.DoesNotContain(payload, stored, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("id=\"kept\"", stored);
        Assert.Empty(run.Result.Warnings.Where(w => w.Key.StartsWith("AnkiMedia")));
    }

    [Fact]
    public async Task Import_SvgWithAnEntity_IsRefusedWithAWarningAndStoresNothing()
    {
        var svg = "<?xml version=\"1.0\"?><!DOCTYPE svg [<!ENTITY x \"boom\">]><svg xmlns=\"http://www.w3.org/2000/svg\"><text>&x;</text></svg>";

        var run = await AnkiImportKit.ImportAsync(
            [Note], new Dictionary<string, byte[]> { ["map.svg"] = Encoding.UTF8.GetBytes(svg) });

        Assert.Empty(Assert.Single(run.Cards).Attachments);
        Assert.Contains(run.Result.Warnings, w => w.Key.StartsWith("AnkiMediaImportFailed"));
        Assert.Empty(Directory.GetFiles(run.ImagesDirectory));
    }

    [Fact]
    public async Task ExportThenImport_CarriesAnSvgImage()
    {
        var package = Path.Combine(Path.GetTempPath(), $"mnemo_anki_svg_{Guid.NewGuid():N}.apkg");
        try
        {
            var first = await AnkiImportKit.ImportAsync(
                [Note],
                new Dictionary<string, byte[]> { ["map.svg"] = Encoding.UTF8.GetBytes(SvgSanitizerTests.Hostile) },
                exportPath: package);
            var original = Assert.Single(Assert.Single(first.Cards).Attachments);

            var second = await AnkiImportKit.ImportFileAsync(package);
            var carried = Assert.Single(Assert.Single(second.Cards).Attachments);
            Assert.EndsWith(".svg", carried.FilePath);
            Assert.Equal(await File.ReadAllBytesAsync(original.FilePath), await File.ReadAllBytesAsync(carried.FilePath));
        }
        finally
        {
            File.Delete(package);
        }
    }
}
