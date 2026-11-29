namespace Mnemo.Infrastructure.Services.Widgets;

/// <summary>Kept only for migration. Property names must match the historical JSON exactly.</summary>
public sealed record LegacyDashboardLayoutEntry(
    string WidgetId,
    int Column,
    int Row,
    int ColSpan,
    int RowSpan);
