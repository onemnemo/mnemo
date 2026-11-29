using System;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using Mnemo.Core.Services;
using Mnemo.Host.Startup;
using Photino.NET;

namespace Mnemo.Host.Chrome;

// A bare WS_POPUP opts out of Snap so the overlapped frame is requested and taken back in WM_NCCALCSIZE. PhotinoX resets the style to a popup in SetFullScreen so fullscreen must reapply it.
[SupportedOSPlatform("windows")]
internal static class WindowFrame
{
    // The delegate behind an installed function pointer must stay reachable while its handle can receive messages.
    private static readonly WindowSubclassTable s_subclasses = new();

    public static void Attach(PhotinoWindow window, ILoggerService? logger = null)
    {
        // The handle exists only after the native window and PhotinoX shows it during construction so the frame arrives after the first paint.
        window.RegisterCreatedHandler((sender, _) =>
        {
            if (sender is PhotinoWindow created)
                Apply(created, logger);
        });
    }

    private static void Apply(PhotinoWindow window, ILoggerService? logger)
    {
        try
        {
            var hwnd = window.WindowHandle;
            if (hwnd == IntPtr.Zero)
                return;

            // Subclass before the styles change so the first WM_NCCALCSIZE from SWP_FRAMECHANGED is already handled.
            var subclass = s_subclasses.Add(hwnd, SubclassProc, GetWindowLongPtrW(hwnd, GWLP_WNDPROC));
            SetWindowLongPtrW(hwnd, GWLP_WNDPROC, Marshal.GetFunctionPointerForDelegate(subclass));

            var style = (long)GetWindowLongPtrW(hwnd, GWL_STYLE);
            style &= ~WS_POPUP;
            style |= WS_CAPTION | WS_SYSMENU | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX;
            SetWindowLongPtrW(hwnd, GWL_STYLE, (IntPtr)style);

            SetWindowPos(hwnd, IntPtr.Zero, 0, 0, 0, 0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);

            // Taking the whole frame back as client area drops Windows 11 corner rounding so it is requested again.
            var preference = DWMWCP_ROUND;
            DwmSetWindowAttribute(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, ref preference, sizeof(int));
        }
        catch (Exception ex)
        {
            // The popup is left as it was on failure because a window that cannot snap still opens.
            if (logger is not null)
                logger.Error(CrashLog.Category, "Native window frame not applied.", ex);
            else
                CrashLog.Write("Native window frame not applied.", ex);
        }
    }

    private static IntPtr SubclassProc(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam)
    {
        if (msg == WM_NCCALCSIZE && wParam != IntPtr.Zero)
        {
            var target = Marshal.PtrToStructure<Rect>(lParam);

            if (IsZoomed(hwnd))
            {
                // A maximized window overhangs the monitor by its hidden frame so the inset keeps the page edges on screen.
                var dpi = GetDpiForWindow(hwnd);
                var padding = GetSystemMetricsForDpi(SM_CXPADDEDBORDER, dpi);
                var x = GetSystemMetricsForDpi(SM_CXFRAME, dpi) + padding;
                var y = GetSystemMetricsForDpi(SM_CYFRAME, dpi) + padding;

                target.Left += x;
                target.Right -= x;
                target.Top += y;
                target.Bottom -= y;

                KeepAutoHideBarReachable(hwnd, ref target);
                Marshal.StructureToPtr(target, lParam, false);
            }

            return IntPtr.Zero;
        }

        if (msg == WM_NCDESTROY)
        {
            // The entry is removed after the predecessor handles it so a teardown message still finds the chain.
            var result = Forward(s_subclasses.PreviousProc(hwnd), hwnd, msg, wParam, lParam);
            s_subclasses.Remove(hwnd);
            return result;
        }

        return Forward(s_subclasses.PreviousProc(hwnd), hwnd, msg, wParam, lParam);
    }

    // CallWindowProcW faults on a null procedure so a missing entry falls back to DefWindowProcW.
    private static IntPtr Forward(IntPtr previous, IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam) =>
        previous == IntPtr.Zero
            ? DefWindowProcW(hwnd, msg, wParam, lParam)
            : CallWindowProcW(previous, hwnd, msg, wParam, lParam);

    // Without this gap the client area covers the monitor and the taskbar stays unreachable until restore.
    private static void KeepAutoHideBarReachable(IntPtr hwnd, ref Rect client)
    {
        var monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
        if (monitor == IntPtr.Zero)
            return;

        var info = new MonitorInfo { Size = Marshal.SizeOf<MonitorInfo>() };
        if (!GetMonitorInfoW(monitor, ref info))
            return;

        switch (FindAutoHideEdge(info.Monitor))
        {
            case ABE_TOP: client.Top += 1; break;
            case ABE_BOTTOM: client.Bottom -= 1; break;
            case ABE_LEFT: client.Left += 1; break;
            case ABE_RIGHT: client.Right -= 1; break;
        }
    }

    private static readonly uint[] Edges = [ABE_TOP, ABE_BOTTOM, ABE_LEFT, ABE_RIGHT];

    private static uint? FindAutoHideEdge(Rect monitor)
    {
        foreach (var edge in Edges)
        {
            var query = new AppBarData
            {
                Size = Marshal.SizeOf<AppBarData>(),
                Edge = edge,
                Rect = monitor,
            };

            if (SHAppBarMessage(ABM_GETAUTOHIDEBAREX, ref query) != IntPtr.Zero)
                return edge;
        }

        // The Windows 11 taskbar does not answer the query above but still reports the mode.
        var state = new AppBarData { Size = Marshal.SizeOf<AppBarData>() };
        if (((long)SHAppBarMessage(ABM_GETSTATE, ref state) & ABS_AUTOHIDE) == 0)
            return null;

        return TaskbarEdgeOn(monitor);
    }

    private static uint? TaskbarEdgeOn(Rect monitor)
    {
        foreach (var className in new[] { "Shell_TrayWnd", "Shell_SecondaryTrayWnd" })
        {
            var bar = IntPtr.Zero;
            while ((bar = FindWindowExW(IntPtr.Zero, bar, className, null)) != IntPtr.Zero)
            {
                if (!IsWindowVisible(bar) || !GetWindowRect(bar, out var rect))
                    continue;

                // A hidden bar keeps a sliver on screen so the edge is read from the side it clings to.
                if (rect.Right <= monitor.Left || rect.Left >= monitor.Right
                    || rect.Bottom <= monitor.Top || rect.Top >= monitor.Bottom)
                    continue;

                if (rect.Right - rect.Left >= rect.Bottom - rect.Top)
                    return rect.Top - monitor.Top < monitor.Bottom - rect.Bottom ? ABE_TOP : ABE_BOTTOM;

                return rect.Left - monitor.Left < monitor.Right - rect.Right ? ABE_LEFT : ABE_RIGHT;
            }
        }

        return null;
    }

    private const int GWL_STYLE = -16;
    private const int GWLP_WNDPROC = -4;

    private const long WS_POPUP = 0x80000000L;
    private const long WS_CAPTION = 0x00C00000L;
    private const long WS_SYSMENU = 0x00080000L;
    private const long WS_THICKFRAME = 0x00040000L;
    private const long WS_MINIMIZEBOX = 0x00020000L;
    private const long WS_MAXIMIZEBOX = 0x00010000L;

    private const uint SWP_NOSIZE = 0x0001;
    private const uint SWP_NOMOVE = 0x0002;
    private const uint SWP_NOZORDER = 0x0004;
    private const uint SWP_NOACTIVATE = 0x0010;
    private const uint SWP_FRAMECHANGED = 0x0020;

    private const uint WM_NCCALCSIZE = 0x0083;
    private const uint WM_NCDESTROY = 0x0082;

    private const int DWMWA_WINDOW_CORNER_PREFERENCE = 33;
    private const int DWMWCP_ROUND = 2;

    private const int SM_CXFRAME = 32;
    private const int SM_CYFRAME = 33;
    private const int SM_CXPADDEDBORDER = 92;

    private const uint MONITOR_DEFAULTTONEAREST = 2;
    private const uint ABM_GETSTATE = 0x00000004;
    private const uint ABM_GETAUTOHIDEBAREX = 0x0000000B;
    private const long ABS_AUTOHIDE = 0x01;
    private const uint ABE_LEFT = 0;
    private const uint ABE_TOP = 1;
    private const uint ABE_RIGHT = 2;
    private const uint ABE_BOTTOM = 3;

    [StructLayout(LayoutKind.Sequential)]
    private struct Rect
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MonitorInfo
    {
        public int Size;
        public Rect Monitor;
        public Rect Work;
        public uint Flags;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct AppBarData
    {
        public int Size;
        public IntPtr Hwnd;
        public uint CallbackMessage;
        public uint Edge;
        public Rect Rect;
        public IntPtr Param;
    }

    [DllImport("user32.dll")]
    private static extern IntPtr GetWindowLongPtrW(IntPtr hwnd, int index);

    [DllImport("user32.dll")]
    private static extern IntPtr SetWindowLongPtrW(IntPtr hwnd, int index, IntPtr value);

    [DllImport("user32.dll")]
    private static extern IntPtr CallWindowProcW(IntPtr previous, IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern IntPtr DefWindowProcW(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int cx, int cy, uint flags);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsZoomed(IntPtr hwnd);

    [DllImport("user32.dll")]
    private static extern uint GetDpiForWindow(IntPtr hwnd);

    [DllImport("user32.dll")]
    private static extern int GetSystemMetricsForDpi(int index, uint dpi);

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint flags);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetMonitorInfoW(IntPtr monitor, ref MonitorInfo info);

    [DllImport("shell32.dll")]
    private static extern IntPtr SHAppBarMessage(uint message, ref AppBarData data);

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr FindWindowExW(IntPtr parent, IntPtr after, string? className, string? windowName);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsWindowVisible(IntPtr hwnd);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetWindowRect(IntPtr hwnd, out Rect rect);
}
