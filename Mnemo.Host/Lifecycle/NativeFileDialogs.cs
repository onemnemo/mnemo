using System;
using System.IO;
using System.Threading.Tasks;
using Photino.NET;

namespace Mnemo.Host.Lifecycle;

// The dev server and tests have no window, so callers offer the browser download.
public sealed class NativeFileDialogs
{
    private PhotinoWindow? _window;

    public bool IsAvailable => _window is not null;

    public void Attach(PhotinoWindow window) => _window = window;

    // Null means the dialog was dismissed or there is no window. The path comes back as typed so
    // TryResolvePath adds any missing extension.
    public Task<string?> PickSaveFileAsync(string title, string? startDirectory, string fileName)
    {
        // The filter is named after the extension so no string needs translating.
        var suffix = Path.GetExtension(fileName).TrimStart('.');
        var filters = suffix.Length == 0
            ? Array.Empty<(string, string[])>()
            : new[] { ($"*.{suffix}", new[] { suffix }) };

        return OnWindowThreadAsync(window =>
            window.ShowSaveFile(title, StartDirectory(startDirectory), filters, fileName));
    }

    public Task<string?> PickOpenFileAsync(string title, string filterName, string[] extensions)
    {
        if (extensions.Length == 0 || extensions.Any(extension =>
                string.IsNullOrWhiteSpace(extension) || extension.IndexOfAny(['*', '.', '/', '\\']) >= 0))
        {
            throw new ArgumentException("Open-file extensions must be bare suffixes.", nameof(extensions));
        }

        return OnWindowThreadAsync(window =>
        {
            var selected = window.ShowOpenFile(title, StartDirectory(null), false, [(filterName, extensions)]);
            return selected?.FirstOrDefault();
        });
    }

    private static string StartDirectory(string? requested) =>
        !string.IsNullOrWhiteSpace(requested) && Directory.Exists(requested)
            ? requested!
            : Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);

    // RunContinuationsAsynchronously keeps the awaiting request off the window thread so the message loop does not stall.
    private Task<string?> OnWindowThreadAsync(Func<PhotinoWindow, string?> show)
    {
        var window = _window;
        if (window is null)
            return Task.FromResult<string?>(null);

        var completion = new TaskCompletionSource<string?>(TaskCreationOptions.RunContinuationsAsynchronously);
        window.Invoke(() =>
        {
            try
            {
                completion.SetResult(show(window));
            }
            catch (Exception ex)
            {
                completion.SetException(ex);
            }
        });

        return completion.Task;
    }
}
