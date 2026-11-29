using System;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Widgets;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Widgets;

/// <summary>With no factory the descriptor serves only the manifest. Asking it for content throws.</summary>
public sealed class BuiltInWidgetDescriptor : IWidgetDescriptor
{
    private readonly IWidgetViewModelFactory? _viewModels;

    public BuiltInWidgetDescriptor(WidgetManifest manifest, IWidgetViewModelFactory? viewModels)
    {
        ArgumentNullException.ThrowIfNull(manifest);
        Manifest = manifest;
        _viewModels = viewModels;
    }

    public WidgetManifest Manifest { get; }

    public Task<IWidgetViewModel> CreateViewModelAsync(
        WidgetInstance instance, IWidgetContext context, CancellationToken cancellationToken = default)
    {
        if (_viewModels is null)
        {
            throw new NotSupportedException(
                $"Widget '{Manifest.WidgetId}' was registered without a view model factory, "
                + "so this process can read its manifest but cannot render it.");
        }

        return _viewModels.CreateAsync(Manifest, instance, context, cancellationToken);
    }
}
