using Mnemo.Infrastructure.Common;

namespace Mnemo.Host.Lifecycle;

// A held lock file always means a live instance because the OS releases it on process death.
public sealed class HostInstanceLock : IDisposable
{
    private const string LockPattern = "host-*.lock";

    private readonly string _directory;
    private readonly string _ownPath;
    private readonly FileStream _handle;

    private HostInstanceLock(string directory, string ownPath, FileStream handle)
    {
        _directory = directory;
        _ownPath = ownPath;
        _handle = handle;
    }

    public static HostInstanceLock Acquire(string? directory = null)
    {
        var dir = directory ?? Path.Combine(MnemoAppPaths.GetLocalUserDataRoot(), "locks");
        Directory.CreateDirectory(dir);
        var path = Path.Combine(dir, $"host-{Guid.NewGuid():N}.lock");
        var handle = new FileStream(path, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.None, 1, FileOptions.DeleteOnClose);
        return new HostInstanceLock(dir, path, handle);
    }

    public bool AnotherInstanceIsRunning()
    {
        if (!Directory.Exists(_directory))
            return false;

        foreach (var candidate in Directory.EnumerateFiles(_directory, LockPattern))
        {
            if (string.Equals(Path.GetFullPath(candidate), Path.GetFullPath(_ownPath), StringComparison.OrdinalIgnoreCase))
                continue;
            if (IsHeld(candidate))
                return true;
        }
        return false;
    }

    private static bool IsHeld(string path)
    {
        try
        {
            using (new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.None))
            {
            }
        }
        catch (FileNotFoundException)
        {
            // Gone between enumeration and probe means its holder exited.
            return false;
        }
        catch (IOException)
        {
            // A sharing violation means a live process holds it exclusively.
            return true;
        }
        catch (UnauthorizedAccessException)
        {
            return true;
        }

        // An openable file is a leftover from an unclean shutdown.
        try
        {
            File.Delete(path);
        }
        catch (IOException)
        {
        }
        catch (UnauthorizedAccessException)
        {
        }
        return false;
    }

    public void Dispose()
    {
        _handle.Dispose();
    }
}
