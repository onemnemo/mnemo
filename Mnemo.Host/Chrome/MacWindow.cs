using System;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using Mnemo.Core.Services;
using Mnemo.Host.Startup;
using Photino.NET;

namespace Mnemo.Host.Chrome;

// PhotinoX's menu lacks Undo and Redo and Hide. The standard app and Edit menus are installed here.
[SupportedOSPlatform("macos")]
internal static class MacWindow
{
    private const string ObjC = "/usr/lib/libobjc.dylib";

    private const double CornerRadius = 10;

    private const ulong CommandKey = 1UL << 20;
    private const ulong ShiftKey = 1UL << 17;
    private const ulong OptionKey = 1UL << 19;

    public static void Attach(PhotinoWindow window, bool inspectable, ILoggerService? logger, ILocalizationService? localization = null)
    {
        // The NSWindow exists only after PhotinoX creates it and installs its own menu so this menu stays.
        window.RegisterCreatedHandler((sender, _) =>
        {
            if (sender is not PhotinoWindow created)
                return;

            Run("menu bar", () => InstallMenu(MacMenuLabels.From(localization)), logger);
            if (localization is not null)
            {
                // Rebuilt on the main thread because the language can change while the app runs.
                localization.LanguageChanged += (_, _) =>
                {
                    try
                    {
                        created.Invoke(() => Run("menu bar", () => InstallMenu(MacMenuLabels.From(localization)), logger));
                    }
                    catch (InvalidOperationException)
                    {
                    }
                };
            }
            Run("window corners", () => RoundCorners(created.WindowHandle), logger);
            if (inspectable)
                Run("web inspector", () => MakeInspectable(created.WindowHandle), logger);
        });
    }

    /// <summary>Ordering the window front does not activate the app. Call on the main thread.</summary>
    public static void ActivateApp(ILoggerService? logger) =>
        Run("app activation", () => Send(Send(Class("NSApplication"), Sel("sharedApplication")), Sel("activateIgnoringOtherApps:"), true), logger);

    /// <summary>Null restores the bundle icon. A file NSImage cannot read is logged and leaves the current icon. Call on the main thread.</summary>
    public static void SetAppIcon(string? path, ILoggerService? logger) =>
        Run("app icon", () =>
        {
            var image = IntPtr.Zero;
            if (path is not null)
            {
                var file = NewString(path);
                image = Send(Send(Class("NSImage"), Sel("alloc")), Sel("initWithContentsOfFile:"), file);
                Send(file, Sel("release"));
                if (image == IntPtr.Zero)
                    throw new InvalidOperationException($"NSImage could not read {path}.");
            }

            Send(Send(Class("NSApplication"), Sel("sharedApplication")), Sel("setApplicationIconImage:"), image);
            // The application retains the image so this release balances the alloc.
            if (image != IntPtr.Zero)
                Send(image, Sel("release"));
        }, logger);

    private static void Run(string what, Action step, ILoggerService? logger)
    {
        try
        {
            step();
        }
        catch (Exception ex)
        {
            logger?.Warning(CrashLog.Category, $"macOS {what} not applied: {ex.Message}");
        }
    }

    private static void InstallMenu(MacMenuLabels labels)
    {
        var mainMenu = NewMenu("");

        // macOS titles the first menu with the app name whatever it is called here.
        var appMenu = NewMenu(labels.AppName);
        AddItem(appMenu, labels.Hide, "hide:", "h");
        AddItem(appMenu, labels.HideOthers, "hideOtherApplications:", "h", CommandKey | OptionKey);
        AddItem(appMenu, labels.ShowAll, "unhideAllApplications:", "");
        AddSeparator(appMenu);
        // Quit stays on terminate so the host can hold the window open for the save.
        AddItem(appMenu, labels.Quit, "terminate:", "q");
        AddSubmenu(mainMenu, appMenu);

        var editMenu = NewMenu(labels.Edit);
        AddItem(editMenu, labels.Undo, "undo:", "z");
        AddItem(editMenu, labels.Redo, "redo:", "z", CommandKey | ShiftKey);
        AddSeparator(editMenu);
        AddItem(editMenu, labels.Cut, "cut:", "x");
        AddItem(editMenu, labels.Copy, "copy:", "c");
        AddItem(editMenu, labels.Paste, "paste:", "v");
        AddItem(editMenu, labels.SelectAll, "selectAll:", "a");
        AddSubmenu(mainMenu, editMenu);

        var app = Send(Class("NSApplication"), Sel("sharedApplication"));
        Send(app, Sel("setMainMenu:"), mainMenu);
    }

    private static void RoundCorners(IntPtr window)
    {
        if (window == IntPtr.Zero)
            return;

        // The rounding needs a transparent window and a chromeless NSWindow is opaque by default.
        Send(window, Sel("setOpaque:"), false);
        Send(window, Sel("setBackgroundColor:"), Send(Class("NSColor"), Sel("clearColor")));

        var content = Send(window, Sel("contentView"));
        Send(content, Sel("setWantsLayer:"), true);
        var layer = Send(content, Sel("layer"));
        SendDouble(layer, Sel("setCornerRadius:"), CornerRadius);
        Send(layer, Sel("setMasksToBounds:"), true);

        // The shadow is traced from the opaque pixels when shown so it follows the corners.
        Send(window, Sel("setHasShadow:"), true);
    }

    private static void MakeInspectable(IntPtr window)
    {
        if (window == IntPtr.Zero)
            return;

        var webView = FindView(Send(window, Sel("contentView")), Class("WKWebView"));
        // isInspectable exists only from macOS 13.3 so older systems rely on the developer extras preference PhotinoX sets.
        if (webView != IntPtr.Zero && SendBool(webView, Sel("respondsToSelector:"), Sel("setInspectable:")))
            Send(webView, Sel("setInspectable:"), true);
    }

    private static IntPtr FindView(IntPtr view, IntPtr cls)
    {
        if (view == IntPtr.Zero || cls == IntPtr.Zero)
            return IntPtr.Zero;
        if (SendBool(view, Sel("isKindOfClass:"), cls))
            return view;

        var subviews = Send(view, Sel("subviews"));
        var count = SendCount(subviews, Sel("count"));
        for (nuint i = 0; i < count; i++)
        {
            var found = FindView(SendIndex(subviews, Sel("objectAtIndex:"), i), cls);
            if (found != IntPtr.Zero)
                return found;
        }

        return IntPtr.Zero;
    }

    private static IntPtr NewMenu(string title) =>
        Send(Send(Class("NSMenu"), Sel("alloc")), Sel("initWithTitle:"), NewString(title));

    private static void AddItem(IntPtr menu, string title, string action, string key, ulong modifiers = CommandKey)
    {
        var item = Send(
            Send(Class("NSMenuItem"), Sel("alloc")),
            Sel("initWithTitle:action:keyEquivalent:"),
            NewString(title),
            Sel(action),
            NewString(key));
        SendMask(item, Sel("setKeyEquivalentModifierMask:"), modifiers);
        Send(menu, Sel("addItem:"), item);
    }

    private static void AddSeparator(IntPtr menu) =>
        Send(menu, Sel("addItem:"), Send(Class("NSMenuItem"), Sel("separatorItem")));

    private static void AddSubmenu(IntPtr mainMenu, IntPtr submenu)
    {
        var holder = Send(Send(Class("NSMenuItem"), Sel("alloc")), Sel("init"));
        Send(holder, Sel("setSubmenu:"), submenu);
        Send(mainMenu, Sel("addItem:"), holder);
    }

    /// <summary>An owned NSString so nothing depends on an autorelease pool being in place.</summary>
    private static IntPtr NewString(string value) =>
        SendUtf8(Send(Class("NSString"), Sel("alloc")), Sel("initWithUTF8String:"), value);

    private static IntPtr Class(string name) => objc_getClass(name);

    private static IntPtr Sel(string name) => sel_registerName(name);

    [DllImport(ObjC)]
    private static extern IntPtr objc_getClass(string name);

    [DllImport(ObjC)]
    private static extern IntPtr sel_registerName(string name);

    // One binding per shape because on arm64 objc_msgSend needs the exact argument types.

    [DllImport(ObjC, EntryPoint = "objc_msgSend")]
    private static extern IntPtr Send(IntPtr receiver, IntPtr selector);

    [DllImport(ObjC, EntryPoint = "objc_msgSend")]
    private static extern IntPtr Send(IntPtr receiver, IntPtr selector, IntPtr arg);

    [DllImport(ObjC, EntryPoint = "objc_msgSend")]
    private static extern IntPtr Send(IntPtr receiver, IntPtr selector, IntPtr arg1, IntPtr arg2, IntPtr arg3);

    [DllImport(ObjC, EntryPoint = "objc_msgSend")]
    private static extern void Send(IntPtr receiver, IntPtr selector, [MarshalAs(UnmanagedType.I1)] bool arg);

    [DllImport(ObjC, EntryPoint = "objc_msgSend")]
    private static extern void SendDouble(IntPtr receiver, IntPtr selector, double arg);

    [DllImport(ObjC, EntryPoint = "objc_msgSend")]
    private static extern void SendMask(IntPtr receiver, IntPtr selector, ulong arg);

    [DllImport(ObjC, EntryPoint = "objc_msgSend")]
    private static extern IntPtr SendUtf8(IntPtr receiver, IntPtr selector, [MarshalAs(UnmanagedType.LPUTF8Str)] string arg);

    [DllImport(ObjC, EntryPoint = "objc_msgSend")]
    [return: MarshalAs(UnmanagedType.I1)]
    private static extern bool SendBool(IntPtr receiver, IntPtr selector, IntPtr arg);

    [DllImport(ObjC, EntryPoint = "objc_msgSend")]
    private static extern nuint SendCount(IntPtr receiver, IntPtr selector);

    [DllImport(ObjC, EntryPoint = "objc_msgSend")]
    private static extern IntPtr SendIndex(IntPtr receiver, IntPtr selector, nuint index);
}
