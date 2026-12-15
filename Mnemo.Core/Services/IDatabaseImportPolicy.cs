using System.Threading;
using System.Threading.Tasks;

namespace Mnemo.Core.Services;

/// <summary>
/// Whether a package may bring its databases in right now. Only sync closes this, since sync does not
/// carry databases.
/// </summary>
public interface IDatabaseImportPolicy
{
    Task<bool> IsOpenAsync(CancellationToken cancellationToken = default);
}
