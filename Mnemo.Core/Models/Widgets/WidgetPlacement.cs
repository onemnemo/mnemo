namespace Mnemo.Core.Models.Widgets;

/// <summary>Transient layout output and never persisted.</summary>
public readonly record struct WidgetPlacement(int Column, int Row, int ColumnSpan, int RowSpan);
