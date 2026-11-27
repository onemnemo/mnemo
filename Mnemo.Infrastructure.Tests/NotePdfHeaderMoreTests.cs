using Mnemo.Core.Models.Notes;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Services.Notes.Pdf;
using Mnemo.Infrastructure.Services.ProfileBackup;
using Mnemo.Infrastructure.Tests.Widgets;

namespace Mnemo.Infrastructure.Tests;

public sealed class NotePdfHeaderMoreTests
{
    private static Note Note() => new() { Title = "T", Blocks = [] };

    private static string Left(string text) =>
        NoteTypstDocumentComposer.Compose(
            Note(),
            new NotePdfExportOptions { Header = new NotePdfHeader([new NotePdfHeaderField(NotePdfHeaderPosition.Left, text)], false) },
            null);

    [Fact]
    public void Clean_ReplacesControlCharactersWithASpace()
    {
        var header = NotePdfHeader.Clean([new NotePdfHeaderField(NotePdfHeaderPosition.Left, "a\nb\tc\r\nd")], false);
        Assert.Equal("a b c  d", header.Fields[0].Text);
    }

    [Fact]
    public void Header_EscapesTheOtherMarkupCharacters()
    {
        Assert.Contains(@"[a\_b \`c\` \<d\> \@e \=f \-g \/h \~i]", Left("a_b `c` <d> @e =f -g /h ~i"));
    }

    [Fact]
    public void Header_EscapesQuotesSoTheyPrintAsTyped()
    {
        Assert.Contains("[say \\\"hi\\\" it\\'s]", Left("say \"hi\" it's"));
    }

    [Fact]
    public void Header_TurnsANewlineIntoALineBreak()
    {
        var typ = Left("a\nb");
        Assert.Contains("[a\\\nb]", typ);
    }

    [Fact]
    public async Task Store_RoundTripsThroughRealJson()
    {
        var storage = new InMemoryStorageProvider();
        await new NotePdfHeaderStore(new SettingsService(storage)).SetAsync(
            "n1",
            new NotePdfHeader(
                [new NotePdfHeaderField(NotePdfHeaderPosition.Right, "Draft"), new NotePdfHeaderField(NotePdfHeaderPosition.Left, "Bio")],
                true));

        var header = await new NotePdfHeaderStore(new SettingsService(storage)).GetAsync("n1");
        Assert.True(header.SkipFirstPage);
        Assert.Equal(
            [new NotePdfHeaderField(NotePdfHeaderPosition.Left, "Bio"), new NotePdfHeaderField(NotePdfHeaderPosition.Right, "Draft")],
            header.Fields);
    }

    [Fact]
    public async Task Store_IgnoresANullStoredEntry()
    {
        var storage = new InMemoryStorageProvider();
        storage.Seed(NotePdfHeaderStore.StorageKey, "{\"n1\":null}");
        var store = new NotePdfHeaderStore(new SettingsService(storage));
        Assert.Empty((await store.GetAsync("n1")).Fields);
        await store.SetAsync("n2", new NotePdfHeader([new NotePdfHeaderField(NotePdfHeaderPosition.Left, "A")], false));
        Assert.Single((await store.GetAsync("n2")).Fields);
    }

    [Fact]
    public async Task Prune_DropsEntriesOfNotesThatAreGone()
    {
        var store = new NotePdfHeaderStore(new SettingsService(new InMemoryStorageProvider()));
        var header = new NotePdfHeader([new NotePdfHeaderField(NotePdfHeaderPosition.Left, "A")], false);
        await store.SetAsync("keep", header);
        await store.SetAsync("gone", header);

        await store.PruneAsync(id => Task.FromResult(id == "keep"));

        Assert.Single((await store.GetAsync("keep")).Fields);
        Assert.Empty((await store.GetAsync("gone")).Fields);
    }

    [Fact]
    public void TheStoredHeadersAreInTheProfileBackup()
    {
        Assert.Equal(ProfileSettingClassification.Portable, ProfileBackupSettingsCatalog.Classify(NotePdfHeaderStore.StorageKey));
    }
}
