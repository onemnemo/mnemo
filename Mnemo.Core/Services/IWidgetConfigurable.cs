using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Widgets;

namespace Mnemo.Core.Services;

public interface IWidgetConfigurable
{
    IReadOnlyList<WidgetSettingSchema> GetSupportedSettings();

    Task<IReadOnlyDictionary<string, string>> GetConfigAsync(CancellationToken cancellationToken = default);

    Task SetConfigAsync(IReadOnlyDictionary<string, string> values, CancellationToken cancellationToken = default);
}
