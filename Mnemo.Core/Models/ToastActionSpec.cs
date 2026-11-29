using System;

namespace Mnemo.Core.Models;

public sealed class ToastActionSpec
{
    public string? PrimaryLabel { get; init; }
    public Action? OnPrimary { get; init; }

    public string? SecondaryLabel { get; init; }
    public Action? OnSecondary { get; init; }

    public bool DismissAfterPrimary { get; init; } = true;

    public bool DismissAfterSecondary { get; init; } = true;

    /// <summary>Not called for the primary or secondary actions or for auto-dismiss.</summary>
    public Action? OnDismissed { get; init; }
}
