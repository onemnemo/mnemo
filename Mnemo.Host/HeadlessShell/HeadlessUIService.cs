using Mnemo.Core.Services;

namespace Mnemo.Host.HeadlessShell;

public sealed class HeadlessUIService : IUIService
{
    public HeadlessUIService(IOverlayService overlays, IThemeService themes)
    {
        Overlays = overlays;
        Themes = themes;
    }

    public IOverlayService Overlays { get; }
    public IThemeService Themes { get; }
}
