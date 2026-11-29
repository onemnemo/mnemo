namespace Mnemo.Core.Models.Widgets;

/// <summary>Columns and rows are grid units. They are never pixels.</summary>
public readonly record struct WidgetSize(int Columns, int Rows)
{
    public override string ToString() => $"{Columns}x{Rows}";
}
