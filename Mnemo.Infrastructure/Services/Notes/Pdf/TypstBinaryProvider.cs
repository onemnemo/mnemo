using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;

namespace Mnemo.Infrastructure.Services.Notes.Pdf;

/// <summary>The binary is fetched per RID by scripts/restore-typst and is not committed.</summary>
public sealed class TypstBinaryProvider
{
    private readonly string _runtimeRoot;
    private readonly string _cacheRoot;
    private readonly object _unpackLock = new();
    private string? _unpacked;
    private string? _unpackError;

    public TypstBinaryProvider(string? runtimeRoot = null, string? cacheRoot = null)
    {
        _runtimeRoot = runtimeRoot ?? Path.Combine(AppContext.BaseDirectory, "TypstRuntime");
        _cacheRoot = cacheRoot ?? DefaultCacheRoot();
    }

    /// <summary>The macOS build ships a zip because codesign rejects the dotted version folder in a bundle.</summary>
    public string PackagePath
    {
        get
        {
            var shipped = Path.Combine(_runtimeRoot, "typst-packages");
            var zip = shipped + ".zip";
            if (Directory.Exists(shipped) || !File.Exists(zip))
                return shipped;

            lock (_unpackLock)
            {
                // The OS can clear the cache while the app runs.
                if (_unpacked is not null && Directory.Exists(_unpacked))
                    return _unpacked;

                try
                {
                    _unpacked = Unpack(zip);
                    _unpackError = null;
                    return _unpacked;
                }
                catch (Exception ex)
                {
                    _unpacked = null;
                    _unpackError = $"Could not unpack '{zip}' into '{_cacheRoot}': {ex.Message}";
                    return shipped;
                }
            }
        }
    }

    private string Unpack(string zip)
    {
        string hash;
        using (var stream = File.OpenRead(zip))
            hash = Convert.ToHexString(SHA256.HashData(stream))[..16].ToLowerInvariant();

        var target = Path.Combine(_cacheRoot, hash);
        if (IsComplete(zip, target))
            return target;

        var staging = target + ".tmp-" + Guid.NewGuid().ToString("N");
        try
        {
            ZipFile.ExtractToDirectory(zip, staging);
            if (Directory.Exists(target))
                Directory.Delete(target, recursive: true);
            Directory.Move(staging, target);
        }
        catch (IOException) when (IsComplete(zip, target))
        {
            // Another process finished the same unpack first.
        }
        finally
        {
            if (Directory.Exists(staging))
                Directory.Delete(staging, recursive: true);
        }
        return target;
    }

    // A cache the OS has partly cleaned is unpacked again.
    private static bool IsComplete(string zip, string target)
    {
        if (!Directory.Exists(target))
            return false;

        using var archive = ZipFile.OpenRead(zip);
        return archive.Entries
            .Where(entry => entry.Name.Length > 0)
            .All(entry =>
            {
                var file = new FileInfo(Path.Combine(target, entry.FullName));
                return file.Exists && file.Length == entry.Length;
            });
    }

    private static string DefaultCacheRoot()
    {
        var root = OperatingSystem.IsMacOS()
            ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Library", "Caches")
            : Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        return Path.Combine(root, "Mnemo", "typst-packages");
    }

    /// <summary>Holds the Geist family so a PDF does not fall back to Typst's serif default.</summary>
    public string FontPath => Path.Combine(_runtimeRoot, "fonts");

    public static string HostRid
    {
        get
        {
            var arch = RuntimeInformation.OSArchitecture switch
            {
                Architecture.X64 => "x64",
                Architecture.Arm64 => "arm64",
                _ => "unknown"
            };
            if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows)) return $"win-{arch}";
            if (RuntimeInformation.IsOSPlatform(OSPlatform.Linux)) return $"linux-{arch}";
            if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX)) return $"osx-{arch}";
            return $"unknown-{arch}";
        }
    }

    private static string BinaryFileName =>
        RuntimeInformation.IsOSPlatform(OSPlatform.Windows) ? "typst.exe" : "typst";

    public string BinaryPath => Path.Combine(_runtimeRoot, "binaries", HostRid, BinaryFileName);

    public bool IsPackageAvailable => Directory.Exists(PackagePath);

    public bool IsBinaryAvailable => File.Exists(BinaryPath);

    public bool IsAvailable => IsBinaryAvailable && IsPackageAvailable;

    public string ResolveBinaryPath()
    {
        if (!IsPackageAvailable)
            throw new TypstToolchainUnavailableException(_unpackError ??
                $"The vendored mitex package is missing at '{PackagePath}'. It is committed under " +
                "Mnemo.Host/TypstRuntime/typst-packages and should ship with the app.");

        if (!IsBinaryAvailable)
            throw new TypstToolchainUnavailableException(
                $"The Typst binary for '{HostRid}' is missing at '{BinaryPath}'. Run " +
                "scripts/restore-typst to fetch it (it is not committed).");

        return BinaryPath;
    }
}

public sealed class TypstToolchainUnavailableException : Exception
{
    public TypstToolchainUnavailableException(string message) : base(message)
    {
    }
}
