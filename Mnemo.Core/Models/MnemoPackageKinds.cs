using System;

namespace Mnemo.Core.Models;

/// <remarks>Kinds are strings because manifests outlive this build. A kind from a later version reads back as itself.</remarks>
public static class MnemoPackageKinds
{
    public const string Export = "export";

    public const string Backup = "backup";

    /// <summary>A package written before kinds existed reads as an export.</summary>
    public static bool IsBackup(string? kind) =>
        string.Equals(kind, Backup, StringComparison.OrdinalIgnoreCase);

    public static string Normalize(string? kind) => IsBackup(kind) ? Backup : Export;
}
