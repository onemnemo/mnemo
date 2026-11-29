using System;
using System.Text.Json;
using Mnemo.Core.Services;
using Mnemo.Host.Startup;
using Photino.NET;

namespace Mnemo.Host.Chrome;

// GTK and Wayland only start a move from a trusted native event so the SPA publishes drag regions. A no-drag region takes precedence over a drag region.
internal static class WindowChrome
{
    /// <summary>Matches the SPA --topbar-h until the SPA reports its own.</summary>
    private const int DefaultDragRegionHeight = 48;

    private const int LinuxResizeBorder = 6;

    public static void Configure(PhotinoWindow window, ILoggerService? logger = null)
    {
        window.SetChromeless(true);

        if (OperatingSystem.IsWindows())
        {
            // WebView2 waits on proxy discovery before its first request so it is told to use no proxy.
            // Drop `--no-proxy-server` if the WebView ever loads remote content.
            window.SetBrowserControlInitParameters(
                "--enable-features=msWebView2EnableDraggableRegions --no-proxy-server");

            WindowFrame.Attach(window, logger);
        }

        if (OperatingSystem.IsLinux())
        {
            window.SetLinuxChromelessResizeBorderThickness(LinuxResizeBorder);
            // Provisional so the window is movable during the first paint. The SPA replaces it on mount.
            window.SetLinuxChromelessDragRegion(DefaultDragRegionHeight, 0, 0);
        }

        window.RegisterWebMessageReceivedHandler((sender, e) => OnWebMessage(sender, e, logger));

        // Snap and shortcuts change the state without our buttons so the glyph follows the window.
        window.RegisterStateChangedHandler((sender, e) =>
            PublishState(sender, e.NewState == PhotinoWindowState.Maximized));
    }

    private static void OnWebMessage(object? sender, WebMessageReceivedEventArgs e, ILoggerService? logger)
    {
        if (sender is not PhotinoWindow window)
            return;

        // Other features share this channel so a foreign message is not an error.
        if (!TryReadType(e.Message, out var type, out var payload) || !type.StartsWith("chrome.", StringComparison.Ordinal))
            return;

        switch (type)
        {
            case "chrome.ready":
                PublishState(window, IsMaximized(window));
                break;

            case "chrome.drag":
                window.BeginWindowDrag();
                break;

            case "chrome.resize":
                if (TryReadEdge(payload, out var edge))
                    window.BeginWindowResize(edge);
                break;

            case "chrome.minimize":
                window.SetMinimized(true);
                break;

            case "chrome.toggle-maximize":
                if (IsMaximized(window))
                    window.Restore();
                else
                    window.Maximize();
                break;

            case "chrome.close":
                // Close rather than exit so the shutdown gate runs and the SPA can save.
                window.Close();
                break;

            case "chrome.drag-regions":
                ApplyDragRegions(window, payload, logger);
                break;
        }
    }

    private static void ApplyDragRegions(PhotinoWindow window, JsonElement payload, ILoggerService? logger)
    {
        if (!OperatingSystem.IsLinux())
            return;

        if (!DragRegionPayload.TryParse(payload, out var drag, out var noDrag))
            return;

        try
        {
            window.SetLinuxChromelessDragRegions(drag, noDrag);
        }
        catch (InvalidOperationException ex)
        {
            // A publish can race teardown and the SPA sends a fresh set on its next layout change.
            logger?.Warning(CrashLog.Category, $"Drag regions not applied: {ex.Message}");
        }
    }

    private static bool IsMaximized(PhotinoWindow window) =>
        window.WindowState == PhotinoWindowState.Maximized;

    private static void PublishState(object? sender, bool maximized)
    {
        if (sender is PhotinoWindow window)
            window.SendWebMessage($"{{\"type\":\"chrome.state\",\"maximized\":{(maximized ? "true" : "false")}}}");
    }

    private static bool TryReadType(string? message, out string type, out JsonElement payload)
    {
        type = string.Empty;
        payload = default;

        if (string.IsNullOrEmpty(message) || message[0] != '{')
            return false;

        try
        {
            using var document = JsonDocument.Parse(message);
            if (!document.RootElement.TryGetProperty("type", out var typeElement) || typeElement.ValueKind != JsonValueKind.String)
                return false;

            type = typeElement.GetString() ?? string.Empty;
            // Clones the element because the document is disposed when this method returns.
            payload = document.RootElement.Clone();
            return true;
        }
        catch (JsonException)
        {
            return false;
        }
    }

    private static bool TryReadEdge(JsonElement payload, out PhotinoWindowEdge edge)
    {
        edge = default;
        if (payload.ValueKind != JsonValueKind.Object
            || !payload.TryGetProperty("edge", out var element)
            || element.ValueKind != JsonValueKind.String)
            return false;

        edge = element.GetString() switch
        {
            "top" => PhotinoWindowEdge.Top,
            "bottom" => PhotinoWindowEdge.Bottom,
            "left" => PhotinoWindowEdge.Left,
            "right" => PhotinoWindowEdge.Right,
            "top-left" => PhotinoWindowEdge.TopLeft,
            "top-right" => PhotinoWindowEdge.TopRight,
            "bottom-left" => PhotinoWindowEdge.BottomLeft,
            "bottom-right" => PhotinoWindowEdge.BottomRight,
            _ => (PhotinoWindowEdge)(-1),
        };

        return edge != (PhotinoWindowEdge)(-1);
    }
}
