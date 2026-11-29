using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Mindmap;

namespace Mnemo.Core.Services;

/// <summary>An unknown algorithm id falls back to Balanced with a logged warning.</summary>
public interface IMindmapLayoutService
{
    Task<Result<LayoutResult>> ComputeAsync(LayoutSnapshot snapshot, CancellationToken cancellationToken = default);
}
