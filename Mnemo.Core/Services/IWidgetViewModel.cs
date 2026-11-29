using System;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Widgets;

namespace Mnemo.Core.Services;

/// <summary>The contract is Avalonia-free so implementations live in the UI layer.</summary>
public interface IWidgetViewModel : IDisposable
{
    WidgetManifest Manifest { get; }

    WidgetSize CurrentSize { get; set; }

    bool IsEditing { get; set; }

    /// <summary>Must not throw for missing or empty data.</summary>
    Task InitializeAsync(CancellationToken cancellationToken = default);

    Task RefreshAsync(CancellationToken cancellationToken = default);
}
