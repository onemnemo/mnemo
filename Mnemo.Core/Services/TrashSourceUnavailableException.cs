using System;

namespace Mnemo.Core.Services;

/// <summary>The ledger row is kept until reconciliation settles it.</summary>
public sealed class TrashSourceUnavailableException(string kind, Exception? innerException = null)
    : InvalidOperationException($"The trash source for '{kind}' could not report what it holds.", innerException)
{
    public string Kind { get; } = kind;
}
