using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Widgets;

namespace Mnemo.Core.Services;

/// <summary>Implementations own schema versioning and migrate legacy formats on load.</summary>
public interface IOverviewLayoutStore
{
    /// <summary>Null means no layout has ever been saved. An empty widget list is kept as a deliberate choice.</summary>
    Task<Result<OverviewLayout?>> LoadAsync(CancellationToken cancellationToken = default);

    Task<Result> SaveAsync(OverviewLayout layout, CancellationToken cancellationToken = default);
}
