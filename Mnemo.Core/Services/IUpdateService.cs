using System;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models;

namespace Mnemo.Core.Services;

/// <summary>Velopack applies updates when installed. GitHub is the only source when portable.</summary>
public interface IUpdateService
{
    bool SupportsInAppApply { get; }

    string CurrentDisplayVersion { get; }

    Task<string> GetChannelAsync(CancellationToken cancellationToken = default);

    /// <summary>Returns null when no newer version is available.</summary>
    Task<Result<AppUpdateInfo?>> CheckForUpdatesAsync(CancellationToken cancellationToken = default);

    /// <summary>Fails without touching the network unless the last check resolved this version.</summary>
    Task<Result> DownloadUpdatesAsync(AppUpdateInfo update, IProgress<int>? progress, CancellationToken cancellationToken = default);

    /// <summary>A successful restart ends this process.</summary>
    Result ApplyUpdatesAndRestart();
}
