using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Mnemo.Infrastructure.Services.ImportExport.Adapters;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

[Collection(AnkiPackageFixture.TestCollection)]
public sealed class FlashcardAnkiColpkgTests
{
    [Fact]
    public void Adapter_ClaimsBothAnkiPackageExtensions_WithApkgFirstForExport()
    {
        var adapter = (FlashcardsAnkiFormatAdapter)System.Runtime.CompilerServices.RuntimeHelpers.GetUninitializedObject(typeof(FlashcardsAnkiFormatAdapter));

        Assert.Equal([".apkg", ".colpkg"], adapter.Extensions);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Import_ColpkgFile_ReadsTheCollection(bool modern)
    {
        var layout = modern ? AnkiFixtureLayout.Modern : AnkiFixtureLayout.Legacy;
        var run = await AnkiImportKit.ImportAsync(
            [new AnkiFixtureCard("Anatomy", "Front", "Back"), new AnkiFixtureCard("Physiology", "Two", "2")],
            layout: layout,
            renameExtension: ".colpkg");

        Assert.True(run.Result.Success, run.Result.ErrorMessage);
        Assert.Equal(["Front", "Two"], run.Cards.Select(c => c.Front).Order().ToArray());
    }
}
