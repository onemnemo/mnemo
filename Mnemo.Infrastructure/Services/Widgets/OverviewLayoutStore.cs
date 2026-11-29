using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Widgets;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Widgets;

/// <summary>The legacy record is left untouched.</summary>
public sealed class OverviewLayoutStore : IOverviewLayoutStore
{
    private const string LayoutKey = "overview_layout_v2";
    private const string LegacyLayoutKey = "overview_dashboard_layout";

    /// <summary>The message SqliteStorageProvider returns for an absent key.</summary>
    private const string KeyNotFoundMessage = "Key not found";

    private const int LegacyGridColumns = 12;
    private const double LegacyCellHeight = 120;
    private const double RowHeight = 150;
    private const int MaxColumns = 4;

    /// <summary>Frozen because v1 only ever shipped these five ids.</summary>
    private static readonly IReadOnlyDictionary<string, string> LegacyWidgetIdMap = new Dictionary<string, string>(StringComparer.Ordinal)
    {
        ["flashcard-stats"] = "mnemo.flashcard-stats",
        ["recent-decks"] = "mnemo.recent-decks",
        ["recent-notes"] = "mnemo.recent-notes",
        ["study-goals"] = "mnemo.study-goals",
        ["usage-summary"] = "mnemo.usage-summary"
    };

    private readonly IStorageProvider _storage;
    private readonly IWidgetRegistry _registry;
    private readonly IWidgetLayoutEngine _layoutEngine;
    private readonly ILoggerService _logger;

    public OverviewLayoutStore(IStorageProvider storage, IWidgetRegistry registry, IWidgetLayoutEngine layoutEngine, ILoggerService logger)
    {
        _storage = storage ?? throw new ArgumentNullException(nameof(storage));
        _registry = registry ?? throw new ArgumentNullException(nameof(registry));
        _layoutEngine = layoutEngine ?? throw new ArgumentNullException(nameof(layoutEngine));
        _logger = logger ?? throw new ArgumentNullException(nameof(logger));
    }

    public async Task<Result<OverviewLayout?>> LoadAsync(CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();

        var current = await _storage.LoadAsync<OverviewLayout>(LayoutKey).ConfigureAwait(false);
        if (current.IsSuccess && current.Value != null)
            return Result<OverviewLayout?>.Success(Normalize(current.Value));

        if (!current.IsSuccess && !IsKeyNotFound(current))
            return Result<OverviewLayout?>.Failure(current.ErrorMessage ?? "Failed to load overview layout.", current.Exception);

        cancellationToken.ThrowIfCancellationRequested();

        var legacy = await _storage.LoadAsync<List<LegacyDashboardLayoutEntry>>(LegacyLayoutKey).ConfigureAwait(false);
        if (legacy.IsSuccess && legacy.Value is { Count: > 0 } entries)
        {
            var migrated = MigrateFromLegacy(entries);
            _logger.Info("Overview", $"Migrated overview layout v1 → v2 ({migrated.Widgets.Count} widgets).");

            var saved = await SaveAsync(migrated, cancellationToken).ConfigureAwait(false);
            if (!saved.IsSuccess)
                _logger.Warning("Overview", $"Migrated layout could not be persisted yet: {saved.ErrorMessage}. It will be retried on next save.");

            return Result<OverviewLayout?>.Success(migrated);
        }

        if (!legacy.IsSuccess && !IsKeyNotFound(legacy))
            return Result<OverviewLayout?>.Failure(legacy.ErrorMessage ?? "Failed to load legacy overview layout.", legacy.Exception);

        // A fresh profile has nothing saved yet. The caller seeds the default board.
        return Result<OverviewLayout?>.Success(null);
    }

    public async Task<Result> SaveAsync(OverviewLayout layout, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(layout);
        cancellationToken.ThrowIfCancellationRequested();

        layout.SchemaVersion = OverviewLayout.CurrentSchemaVersion;
        SeedCoordinates(layout);
        NormalizeOrder(layout);

        return await _storage.SaveAsync(LayoutKey, layout).ConfigureAwait(false);
    }

    private static bool IsKeyNotFound(Result result)
        => string.Equals(result.ErrorMessage, KeyNotFoundMessage, StringComparison.Ordinal);

    private OverviewLayout Normalize(OverviewLayout layout)
    {
        foreach (var instance in layout.Widgets)
        {
            instance.Settings ??= new Dictionary<string, string>(StringComparer.Ordinal);

            var manifest = _registry.GetDescriptor(instance.WidgetId)?.Manifest;
            if (manifest != null)
                instance.Size = manifest.NearestSupportedSize(instance.Size);
            else if (instance.Size.Columns < 1 || instance.Size.Rows < 1)
                instance.Size = new WidgetSize(1, 1);
        }

        // Seed coordinates in the widgets' flow order so a pre-coords (schema ≤ 2) layout packs
        // exactly as it did before free-grid placement shipped. The board looks identical on load.
        layout.Widgets = layout.Widgets.OrderBy(w => w.Order).ToList();
        SeedCoordinates(layout);
        NormalizeOrder(layout);
        return layout;
    }

    /// <summary>Already placed widgets stay fixed while unassigned ones drop into the first free cell.</summary>
    private void SeedCoordinates(OverviewLayout layout)
    {
        if (layout.Widgets.Count == 0)
            return;

        var desired = layout.Widgets
            .Select(w => new WidgetDesiredPlacement(w.Column, w.Row, w.Size))
            .ToList();

        var placements = _layoutEngine.Resolve(desired, MaxColumns);
        for (var i = 0; i < layout.Widgets.Count; i++)
        {
            layout.Widgets[i].Column = placements[i].Column;
            layout.Widgets[i].Row = placements[i].Row;
        }
    }

    private OverviewLayout MigrateFromLegacy(IReadOnlyList<LegacyDashboardLayoutEntry> entries)
    {
        var layout = new OverviewLayout();

        var ordered = entries
            .Where(e => !string.IsNullOrWhiteSpace(e.WidgetId))
            .OrderBy(e => e.Row)
            .ThenBy(e => e.Column);

        foreach (var entry in ordered)
        {
            var widgetId = LegacyWidgetIdMap.GetValueOrDefault(entry.WidgetId, entry.WidgetId);
            var manifest = _registry.GetDescriptor(widgetId)?.Manifest;

            var scaled = ScaleLegacySize(entry.ColSpan, entry.RowSpan);
            var instance = new WidgetInstance
            {
                WidgetId = widgetId,
                Size = manifest?.NearestSupportedSize(scaled) ?? scaled,
                Settings = manifest?.CreateDefaultSettings() ?? new Dictionary<string, string>(StringComparer.Ordinal)
            };

            layout.Widgets.Add(instance);
        }

        NormalizeOrder(layout);
        return layout;
    }

    private static WidgetSize ScaleLegacySize(int colSpan, int rowSpan)
    {
        var columns = Math.Clamp((int)Math.Round(colSpan * (double)MaxColumns / LegacyGridColumns), 1, MaxColumns);
        var rows = Math.Max(1, (int)Math.Round(rowSpan * LegacyCellHeight / RowHeight));
        return new WidgetSize(columns, rows);
    }

    private static void NormalizeOrder(OverviewLayout layout)
    {
        var ordered = layout.Widgets
            .OrderBy(w => w.Row)
            .ThenBy(w => w.Column)
            .ThenBy(w => w.Order)
            .ToList();
        for (var i = 0; i < ordered.Count; i++)
            ordered[i].Order = i;
        layout.Widgets = ordered;
    }
}
