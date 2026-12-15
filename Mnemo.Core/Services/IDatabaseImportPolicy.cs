using System.Threading;
using System.Threading.Tasks;

namespace Mnemo.Core.Services;

/// <summary>
/// Whether a package may import its databases. Only sync turns this off because it does not sync databases.
/// </summary>
public interface IDatabaseImportPolicy
{
    Task<bool> IsOpenAsync(CancellationToken cancellationToken = default);
}
