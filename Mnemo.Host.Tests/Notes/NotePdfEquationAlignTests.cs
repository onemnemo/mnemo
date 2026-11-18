using Mnemo.Core.Services;
using Mnemo.Host.Notes;
using Xunit;

namespace Mnemo.Host.Tests.Notes;

public sealed class NotePdfEquationAlignTests
{
    [Theory]
    [InlineData("left", NotePdfEquationAlignment.Left)]
    [InlineData(" LEFT ", NotePdfEquationAlignment.Left)]
    [InlineData("centre", NotePdfEquationAlignment.Center)]
    [InlineData("right", NotePdfEquationAlignment.Center)]
    [InlineData("", NotePdfEquationAlignment.Center)]
    [InlineData(null, NotePdfEquationAlignment.Center)]
    public void Only_left_moves_block_equations(string? value, NotePdfEquationAlignment expected)
    {
        Assert.Equal(expected, NotePdfEndpoints.ParseEquationAlign(value));
    }
}
