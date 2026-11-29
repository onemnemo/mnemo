using Mnemo.Host.Startup;

namespace Mnemo.Host.Tests.Startup;

public sealed class WindowSizingTests
{
    [Fact]
    public void ARoomyDisplayGetsThePreferredSize()
    {
        var bounds = WindowSizing.Resolve(2560, 1400);

        Assert.Equal(WindowSizing.PreferredWidth, bounds.Width);
        Assert.Equal(WindowSizing.PreferredHeight, bounds.Height);
    }

    [Fact]
    public void ASmallLaptopGetsAWindowThatFitsIt()
    {
        var bounds = WindowSizing.Resolve(1366, 728);

        Assert.Equal(1366, bounds.Width);
        Assert.Equal(728, bounds.Height);
    }

    [Fact]
    public void OnlyTheOverhangingDimensionIsClamped()
    {
        var bounds = WindowSizing.Resolve(1280, 1440);

        Assert.Equal(1280, bounds.Width);
        Assert.Equal(WindowSizing.PreferredHeight, bounds.Height);
    }

    [Theory]
    [InlineData(0, 0)]
    [InlineData(-1, -1)]
    public void AnUnmeasurableDisplayFallsBackToThePreferredSize(int width, int height)
    {
        var bounds = WindowSizing.Resolve(width, height);

        Assert.Equal(WindowSizing.PreferredWidth, bounds.Width);
        Assert.Equal(WindowSizing.PreferredHeight, bounds.Height);
    }

    [Fact]
    public void TheMinimumIsNeverLargerThanTheWindowItConstrains()
    {
        var bounds = WindowSizing.Resolve(800, 600);

        Assert.Equal(800, bounds.MinWidth);
        Assert.Equal(600, bounds.MinHeight);
    }

    [Fact]
    public void ARoomyDisplayKeepsTheRealMinimum()
    {
        var bounds = WindowSizing.Resolve(2560, 1400);

        Assert.Equal(WindowSizing.MinimumWidth, bounds.MinWidth);
        Assert.Equal(WindowSizing.MinimumHeight, bounds.MinHeight);
    }
}
