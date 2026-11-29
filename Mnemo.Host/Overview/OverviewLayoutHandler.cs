using System.Diagnostics.CodeAnalysis;
using Mnemo.Core.Models.Widgets;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;

namespace Mnemo.Host.Overview;

// Three states since the two no-board cases need opposite client behaviour.
public enum OverviewLayoutLoadStatus
{
    Loaded,
    NeverSaved,
    Failed
}

public sealed record OverviewLayoutLoadResult(
    OverviewLayoutLoadStatus Status,
    OverviewLayoutDto? Layout,
    string? ErrorMessage)
{
    public static OverviewLayoutLoadResult Loaded(OverviewLayoutDto layout)
        => new(OverviewLayoutLoadStatus.Loaded, layout, null);

    public static OverviewLayoutLoadResult NeverSaved()
        => new(OverviewLayoutLoadStatus.NeverSaved, null, null);

    public static OverviewLayoutLoadResult Failed(string errorMessage)
        => new(OverviewLayoutLoadStatus.Failed, null, errorMessage);
}

public enum OverviewLayoutSaveStatus
{
    Saved,
    Malformed,
    Failed
}

public sealed record OverviewLayoutSaveResult(OverviewLayoutSaveStatus Status, string? ErrorMessage)
{
    public static OverviewLayoutSaveResult Saved() => new(OverviewLayoutSaveStatus.Saved, null);

    public static OverviewLayoutSaveResult Malformed(string errorMessage)
        => new(OverviewLayoutSaveStatus.Malformed, errorMessage);

    public static OverviewLayoutSaveResult Failed(string errorMessage)
        => new(OverviewLayoutSaveStatus.Failed, errorMessage);
}

// Kept out of the endpoint so it can be tested directly.
public static class OverviewLayoutHandler
{
    // Placement allocates one array per row so an unbounded row would let a caller set the allocation size.
    private const int MaxBoardRow = 1024;

    public static async Task<OverviewLayoutLoadResult> LoadAsync(
        IOverviewLayoutStore store,
        CancellationToken cancellationToken)
    {
        var loaded = await store.LoadAsync(cancellationToken).ConfigureAwait(false);
        if (!loaded.IsSuccess)
            return OverviewLayoutLoadResult.Failed(loaded.ErrorMessage ?? "The overview layout could not be read.");

        // A non-null layout with no widgets is a board the user cleared.
        return loaded.Value is { } layout
            ? OverviewLayoutLoadResult.Loaded(OverviewLayoutDto.FromModel(layout))
            : OverviewLayoutLoadResult.NeverSaved();
    }

    public static async Task<OverviewLayoutSaveResult> SaveAsync(
        IOverviewLayoutStore store,
        OverviewLayoutDto? body,
        CancellationToken cancellationToken)
    {
        if (!TryBuildLayout(body, out var layout, out var reason))
            return OverviewLayoutSaveResult.Malformed(reason);

        // The store mutates the instance it is given so this builds a fresh model.
        var saved = await store.SaveAsync(layout, cancellationToken).ConfigureAwait(false);
        return saved.IsSuccess
            ? OverviewLayoutSaveResult.Saved()
            : OverviewLayoutSaveResult.Failed(saved.ErrorMessage ?? "The overview layout could not be saved.");
    }

    // Unknown ids are kept so a removed widget shows as a placeholder.
    private static bool TryBuildLayout(
        OverviewLayoutDto? body,
        [NotNullWhen(true)] out OverviewLayout? layout,
        [NotNullWhen(false)] out string? reason)
    {
        layout = null;

        if (body is null)
        {
            reason = "No layout body.";
            return false;
        }

        if (body.Widgets is null)
        {
            reason = "The layout has no widget list. Send an empty array to clear the board.";
            return false;
        }

        var widgets = new List<WidgetInstance>(body.Widgets.Count);
        foreach (var widget in body.Widgets)
        {
            if (widget is null)
            {
                reason = "The widget list contains a null entry.";
                return false;
            }

            if (string.IsNullOrWhiteSpace(widget.WidgetId))
            {
                reason = "Every widget needs a widgetId.";
                return false;
            }

            if (widget.Size is null)
            {
                reason = $"Widget '{widget.WidgetId}' has no size.";
                return false;
            }

            if (widget.Row > MaxBoardRow)
            {
                reason = $"Widget '{widget.WidgetId}' sits at row {widget.Row}; the board ends at row {MaxBoardRow}.";
                return false;
            }

            if (widget.Size.Rows > MaxBoardRow)
            {
                reason = $"Widget '{widget.WidgetId}' is {widget.Size.Rows} rows tall; the board ends at row {MaxBoardRow}.";
                return false;
            }

            widgets.Add(new WidgetInstance
            {
                // A zero id is not an identity so one is minted to keep two widgets from sharing settings.
                InstanceId = widget.InstanceId == Guid.Empty ? Guid.NewGuid() : widget.InstanceId,
                WidgetId = widget.WidgetId,
                Size = new WidgetSize(widget.Size.Columns, widget.Size.Rows),
                Column = widget.Column,
                Row = widget.Row,
                Order = widget.Order,
                Settings = widget.Settings is null
                    ? new Dictionary<string, string>(StringComparer.Ordinal)
                    : new Dictionary<string, string>(widget.Settings, StringComparer.Ordinal)
            });
        }

        layout = new OverviewLayout
        {
            ProfileId = string.IsNullOrWhiteSpace(body.ProfileId) ? OverviewLayout.DefaultProfileId : body.ProfileId,
            Widgets = widgets
        };
        reason = null;
        return true;
    }
}
