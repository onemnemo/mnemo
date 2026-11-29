using System;

namespace Mnemo.Core.Services;

public sealed class NavigationChangedEventArgs : EventArgs
{
    /// <summary>Null on first navigation.</summary>
    public string? PreviousRoute { get; init; }

    public required string Route { get; init; }

    public object? PreviousViewModel { get; init; }

    public object? ViewModel { get; init; }
}
