using System;
using System.Collections.Generic;

namespace Mnemo.Core.Models;

public sealed class MnemoPackageManifest
{
    public string Format { get; set; } = "mnemo-package";

    public int Version { get; set; } = 1;

    public DateTimeOffset CreatedAtUtc { get; set; } = DateTimeOffset.UtcNow;

    public string? CreatedByAppVersion { get; set; }

    /// <summary>Import discovery remains authoritative.</summary>
    public string? PackageKind { get; set; }

    /// <summary>A package written before this field existed reads as an export.</summary>
    public string? Kind { get; set; }

    /// <remarks>Stored as a settings value. Null on a package written before it existed.</remarks>
    public string? CollectionId { get; set; }

    public List<MnemoPackageEntry> Entries { get; set; } = new();

    public List<MnemoPackageAsset> Assets { get; set; } = new();
}

public sealed class MnemoPackageEntry
{
    public string PayloadType { get; set; } = string.Empty;

    public int ItemCount { get; set; }

    public int SchemaVersion { get; set; } = 1;

    public string Path { get; set; } = string.Empty;

    public List<string> Capabilities { get; set; } = new();
}

public sealed class MnemoPackageAsset
{
    public string Path { get; set; } = string.Empty;

    public long SizeBytes { get; set; }

    public string? ChecksumSha256 { get; set; }
}
