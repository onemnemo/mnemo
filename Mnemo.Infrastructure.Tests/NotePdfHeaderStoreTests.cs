using Mnemo.Core.Models.Notes;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Notes.Pdf;
using Mnemo.Infrastructure.Tests.Proofing;

namespace Mnemo.Infrastructure.Tests;

public sealed class NotePdfHeaderStoreTests
{
    private static NotePdfHeader Header(string text, NotePdfHeaderPosition at = NotePdfHeaderPosition.Left, bool skip = false) =>
        new([new NotePdfHeaderField(at, text)], skip);

    [Fact]
    public async Task ANoteNeverExported_StartsEmpty()
    {
        var store = new NotePdfHeaderStore(new MemorySettings());
        var header = await store.GetAsync("n1");
        Assert.Empty(header.Fields);
        Assert.False(header.SkipFirstPage);
    }

    [Fact]
    public async Task EachNoteKeepsItsOwnHeader()
    {
        var store = new NotePdfHeaderStore(new MemorySettings());
        await store.SetAsync("a", Header("Alpha", skip: true));
        await store.SetAsync("b", Header("Beta", NotePdfHeaderPosition.Right));

        var a = await store.GetAsync("a");
        var b = await store.GetAsync("b");
        Assert.Equal("Alpha", a.Fields[0].Text);
        Assert.True(a.SkipFirstPage);
        Assert.Equal(NotePdfHeaderPosition.Right, b.Fields[0].Position);
        Assert.Empty((await store.GetAsync("c")).Fields);
    }

    [Fact]
    public async Task ASecondStoreOverTheSameSettingsReadsWhatWasSaved()
    {
        var settings = new MemorySettings();
        await new NotePdfHeaderStore(settings).SetAsync("a", Header("Alpha"));
        Assert.Equal("Alpha", (await new NotePdfHeaderStore(settings).GetAsync("a")).Fields[0].Text);
    }

    [Fact]
    public async Task ClearingTheFields_RemovesTheEntry()
    {
        var settings = new MemorySettings();
        var store = new NotePdfHeaderStore(settings);
        await store.SetAsync("a", Header("Alpha"));
        await store.SetAsync("a", new NotePdfHeader([], true));
        Assert.Empty((await store.GetAsync("a")).Fields);
        Assert.False((await store.GetAsync("a")).SkipFirstPage);
    }
}
