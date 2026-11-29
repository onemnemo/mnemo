using Mnemo.Core.Services;
using Mnemo.Host.Chrome;
using Mnemo.Host.Startup;
using Photino.NET;

namespace Mnemo.Host.Lifecycle;

internal sealed class WindowActivation
{
    private readonly ILoggerService _logger;
    private PhotinoWindow? _window;

    public WindowActivation(ILoggerService logger)
    {
        _logger = logger;
    }

    public void Attach(PhotinoWindow window) => Volatile.Write(ref _window, window);

    // A window held open by a save prompt still counts as open.
    public bool Activate()
    {
        var window = Volatile.Read(ref _window);

        if (window is null || !window.IsInitialized)
            return true;

        if (window.IsClosed)
            return false;

        window.Invoke(() =>
        {
            try
            {
                // Restore first because BringToFront does not restore a minimized window on every platform.
                if (window.WindowState == PhotinoWindowState.Minimized)
                    window.SetMinimized(false);
                window.BringToFront();
                if (OperatingSystem.IsMacOS())
                    MacWindow.ActivateApp(_logger);
            }
            catch (InvalidOperationException ex)
            {
                _logger.Warning(CrashLog.Category, $"The window could not be brought forward: {ex.Message}");
            }
        });
        return true;
    }
}
