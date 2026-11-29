using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Widgets;

namespace Mnemo.Core.Services;

public interface IWidgetDescriptor
{
    WidgetManifest Manifest { get; }

    Task<IWidgetViewModel> CreateViewModelAsync(WidgetInstance instance, IWidgetContext context, CancellationToken cancellationToken = default);
}
