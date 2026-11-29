using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;

namespace Mnemo.Core.Services;

public interface ITranslationSource
{
    /// <summary>Returns an empty dictionary when the culture is not available.</summary>
    Task<IReadOnlyDictionary<string, IReadOnlyDictionary<string, string>>> GetTranslationsForCultureAsync(
        string cultureCode,
        CancellationToken cancellationToken = default);
}
