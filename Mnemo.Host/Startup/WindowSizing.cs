using System.Runtime.InteropServices;
using System.Runtime.Versioning;

namespace Mnemo.Host.Startup;

// The app draws its own caption buttons so a window larger than the display loses them.
public static class WindowSizing
{
    public const int PreferredWidth = 1440;
    public const int PreferredHeight = 900;

    /// <summary>Below this the sidebar and the content pane stop coexisting.</summary>
    public const int MinimumWidth = 960;
    public const int MinimumHeight = 640;

    public readonly record struct WindowBounds(int Width, int Height, int MinWidth, int MinHeight);

    public static WindowBounds Resolve() =>
        TryGetPrimaryWorkArea(out var width, out var height) ? Resolve(width, height) : Resolve(0, 0);

    // A non-positive dimension means it could not be measured so the preferred value stands.
    public static WindowBounds Resolve(int workAreaWidth, int workAreaHeight)
    {
        var width = Fit(PreferredWidth, workAreaWidth);
        var height = Fit(PreferredHeight, workAreaHeight);

        // A minimum above the window size would force a window bigger than the screen.
        return new WindowBounds(width, height, Math.Min(MinimumWidth, width), Math.Min(MinimumHeight, height));
    }

    private static int Fit(int preferred, int available) =>
        available > 0 ? Math.Min(preferred, available) : preferred;

    // Photino exposes monitors only after the window exists. That is too late to size it.
    // Only Windows reports a true work area. macOS and Linux measure the whole display.
    private static bool TryGetPrimaryWorkArea(out int width, out int height)
    {
        width = 0;
        height = 0;

        if (OperatingSystem.IsWindows())
            return TryGetWindowsPrimaryWorkArea(out width, out height);

        if (OperatingSystem.IsMacOS())
            return TryGetMacOSPrimaryDisplay(out width, out height);

        if (OperatingSystem.IsLinux())
            return TryGetLinuxPrimaryDisplay(out width, out height);

        return false;
    }

    // Points are the unit a mac window is sized in. No scaling is needed.
    [SupportedOSPlatform("macos")]
    private static bool TryGetMacOSPrimaryDisplay(out int width, out int height)
    {
        width = 0;
        height = 0;

        try
        {
            var bounds = CGDisplayBounds(CGMainDisplayID());
            width = (int)bounds.Width;
            height = (int)bounds.Height;
            return width > 0 && height > 0;
        }
        catch (Exception)
        {
            return false;
        }
    }

    // Xlib is used because the shell runs under XWayland on Wayland sessions.
    [SupportedOSPlatform("linux")]
    private static bool TryGetLinuxPrimaryDisplay(out int width, out int height)
    {
        width = 0;
        height = 0;

        var display = IntPtr.Zero;
        try
        {
            // Null opens the display named in DISPLAY. The app window opens on the same one.
            display = XOpenDisplay(null);
            if (display == IntPtr.Zero)
                return false;

            var screen = XDefaultScreen(display);
            width = XDisplayWidth(display, screen);
            height = XDisplayHeight(display, screen);
            return width > 0 && height > 0;
        }
        catch (Exception)
        {
            return false;
        }
        finally
        {
            if (display != IntPtr.Zero)
                XCloseDisplay(display);
        }
    }

    [SupportedOSPlatform("windows")]
    private static bool TryGetWindowsPrimaryWorkArea(out int width, out int height)
    {
        width = 0;
        height = 0;

        try
        {
            // Matched to the window's per-monitor awareness so the work area is not scaled by display scaling.
            Rect area;
            var previous = SetThreadDpiAwarenessContext(DpiAwarenessContextPerMonitorAwareV2);
            try
            {
                if (!SystemParametersInfoW(SpiGetWorkArea, 0, out area, 0))
                    return false;
            }
            finally
            {
                if (previous != IntPtr.Zero)
                    SetThreadDpiAwarenessContext(previous);
            }

            width = area.Right - area.Left;
            height = area.Bottom - area.Top;
            return width > 0 && height > 0;
        }
        catch (Exception)
        {
            return false;
        }
    }

    private const uint SpiGetWorkArea = 0x0030;
    private static readonly IntPtr DpiAwarenessContextPerMonitorAwareV2 = -4;

    [StructLayout(LayoutKind.Sequential)]
    private struct Rect
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SystemParametersInfoW(uint action, uint param, out Rect result, uint update);

    [DllImport("user32.dll")]
    private static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);

    [StructLayout(LayoutKind.Sequential)]
    private struct CGRect
    {
        public double X;
        public double Y;
        public double Width;
        public double Height;
    }

    private const string CoreGraphics = "/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics";

    [DllImport(CoreGraphics)]
    private static extern uint CGMainDisplayID();

    [DllImport(CoreGraphics)]
    private static extern CGRect CGDisplayBounds(uint display);

    private const string X11 = "libX11.so.6";

    [DllImport(X11)]
    private static extern IntPtr XOpenDisplay(string? name);

    [DllImport(X11)]
    private static extern int XCloseDisplay(IntPtr display);

    [DllImport(X11)]
    private static extern int XDefaultScreen(IntPtr display);

    [DllImport(X11)]
    private static extern int XDisplayWidth(IntPtr display, int screen);

    [DllImport(X11)]
    private static extern int XDisplayHeight(IntPtr display, int screen);
}
