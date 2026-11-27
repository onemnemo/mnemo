using System;
using System.IO;
using System.Text.Json;

namespace Mnemo.Core.Models;

/// <summary>
/// The reason codes a transfer warning sends in its <c>error</c> parameter. The client words each
/// one in the reader's language. The exception or message behind it stays in the log.
/// </summary>
public static class TransferReason
{
    public const string Missing = "Missing";
    public const string Damaged = "Damaged";
    public const string Unreadable = "Unreadable";
    public const string Unsupported = "Unsupported";
    public const string Unknown = "Unknown";

    public static string Of(Exception ex) => ex switch
    {
        FileNotFoundException or DirectoryNotFoundException => Missing,
        InvalidDataException or JsonException => Damaged,
        NotSupportedException => Unsupported,
        IOException or UnauthorizedAccessException => Unreadable,
        _ => Unknown,
    };
}
