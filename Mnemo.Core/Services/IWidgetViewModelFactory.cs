using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Widgets;

namespace Mnemo.Core.Services;

/// <summary>A process that never renders a board runs without one.</summary>
public interface IWidgetViewModelFactory
{
    Task<IWidgetViewModel> CreateAsync(
        WidgetManifest manifest,
        WidgetInstance instance,
        IWidgetContext context,
        CancellationToken cancellationToken = default);
}
