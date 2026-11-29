using System.Threading;
using System.Threading.Tasks;

namespace Mnemo.Core.Services;

/// <summary>Nothing reads or writes a note until this reports complete.</summary>
public interface INoteSidMigrator
{
    bool IsComplete { get; }

    Task MigrateAsync(CancellationToken cancellationToken = default);
}
