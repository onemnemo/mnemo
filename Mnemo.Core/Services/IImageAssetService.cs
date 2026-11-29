using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models;

namespace Mnemo.Core.Services;

public interface IImageAssetService
{
    /// <remarks>The extension is read from the content and not the file name. Files over 20 MB or of an unsupported type fail.</remarks>
    Task<Result<string>> ImportAndCopyAsync(string sourcePath, CancellationToken cancellationToken = default);
}
