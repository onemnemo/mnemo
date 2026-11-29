using System.Threading.Tasks;
using Mnemo.Core.Models;

namespace Mnemo.Core.Services;

public interface IStorageProvider
{
    Task<Result> SaveAsync<T>(string key, T data);

    /// <summary>A missing key fails without an exception. SettingsService.ExistsAsync relies on that difference.</summary>
    Task<Result<T?>> LoadAsync<T>(string key);

    Task<Result> DeleteAsync(string key);
}

