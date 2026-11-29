namespace Mnemo.Core.Models.Widgets;

/// <summary>A value of -1 means unassigned.</summary>
public readonly record struct WidgetDesiredPlacement(int Column, int Row, WidgetSize Size);
