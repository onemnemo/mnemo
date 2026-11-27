using Mnemo.Core.Models.Notes;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Host.Notes;
using Xunit;

namespace Mnemo.Host.Tests.Notes;

public sealed class NotePdfHeaderTests
{
    [Fact]
    public void NoBody_GivesNoHeader()
    {
        var header = NotePdfEndpoints.ParseHeader(null, null);
        Assert.Empty(header.Fields);
        Assert.False(header.SkipFirstPage);
    }

    [Fact]
    public void Fields_AreTrimmedAndEmptyOnesDropped()
    {
        var header = NotePdfEndpoints.ParseHeader(
            [new("  Draft  ", "left"), new("   ", "right"), new("Mnemo", "Centre")], true);

        Assert.True(header.SkipFirstPage);
        Assert.Equal(
            [new NotePdfHeaderField(NotePdfHeaderPosition.Left, "Draft"), new NotePdfHeaderField(NotePdfHeaderPosition.Center, "Mnemo")],
            header.Fields);
    }

    [Fact]
    public void OnlyTheFirstFieldForAPositionIsKept()
    {
        var header = NotePdfEndpoints.ParseHeader([new("one", "left"), new("two", "left")], false);
        Assert.Equal([new NotePdfHeaderField(NotePdfHeaderPosition.Left, "one")], header.Fields);
    }

    [Fact]
    public void LongTextIsCutAndAnUnknownPositionIsDropped()
    {
        var header = NotePdfEndpoints.ParseHeader([new(new string('x', 500), "right"), new("lost", "middle")], false);
        Assert.Single(header.Fields);
        Assert.Equal(NotePdfHeader.MaxTextLength, header.Fields[0].Text.Length);
    }

    [Fact]
    public void TheRequestBodyReachesTheOptions()
    {
        var dto = new NotePdfExportOptionsDto(
            HeaderFields: [new("Draft", "right")],
            SkipFirstPage: true);
        var header = NotePdfEndpoints.ParseHeader(dto.HeaderFields, dto.SkipFirstPage);
        Assert.Equal(NotePdfHeaderPosition.Right, header.Fields[0].Position);
        Assert.True(header.SkipFirstPage);
    }

    [Fact]
    public void TheDtoRoundTrips()
    {
        var header = NotePdfEndpoints.ParseHeader([new("A", "center")], true);
        var dto = NotePdfEndpoints.ToDto(header);
        Assert.Equal("center", dto.HeaderFields![0].Position);
        var again = NotePdfEndpoints.ParseHeader(dto.HeaderFields, dto.SkipFirstPage);
        Assert.Equal(header.Fields, again.Fields);
        Assert.Equal(header.SkipFirstPage, again.SkipFirstPage);
    }
}
