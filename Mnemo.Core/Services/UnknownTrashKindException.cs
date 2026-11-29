using System;

namespace Mnemo.Core.Services;

public sealed class UnknownTrashKindException(string kind)
    : InvalidOperationException($"No trash source is registered for the kind '{kind}'.")
{
    public string Kind { get; } = kind;
}
