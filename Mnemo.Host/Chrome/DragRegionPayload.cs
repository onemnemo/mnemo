using System;
using System.Collections.Generic;
using System.Text.Json;
using Photino.NET;

namespace Mnemo.Host.Chrome;

/// <summary>Rectangles are CSS pixels. A malformed payload is refused as a whole.</summary>
internal static class DragRegionPayload
{
    private const int MaxRegionsPerList = 128;

    public static bool TryParse(
        JsonElement payload,
        out IReadOnlyList<LayoutRegion> drag,
        out IReadOnlyList<LayoutRegion> noDrag)
    {
        drag = [];
        noDrag = [];

        if (payload.ValueKind != JsonValueKind.Object
            || !TryReadList(payload, "drag", out var dragList)
            || !TryReadList(payload, "noDrag", out var noDragList))
        {
            return false;
        }

        drag = dragList;
        noDrag = noDragList;
        return true;
    }

    private static bool TryReadList(JsonElement payload, string name, out List<LayoutRegion> regions)
    {
        regions = [];

        if (!payload.TryGetProperty(name, out var array) || array.ValueKind != JsonValueKind.Array)
            return false;

        foreach (var element in array.EnumerateArray())
        {
            if (!TryReadRegion(element, out var region))
                return false;

            if (region is { } value && regions.Count < MaxRegionsPerList)
                regions.Add(value);
        }

        return true;
    }

    private static bool TryReadRegion(JsonElement element, out LayoutRegion? region)
    {
        region = null;

        if (element.ValueKind != JsonValueKind.Object
            || !TryReadInt(element, "x", out var x)
            || !TryReadInt(element, "y", out var y)
            || !TryReadInt(element, "w", out var width)
            || !TryReadInt(element, "h", out var height)
            || width < 0
            || height < 0)
        {
            return false;
        }

        // A collapsed element must not become a zero-size hole.
        if (width == 0 || height == 0)
            return true;

        // Negative origins are fractional pixel artifacts of the SPA clamp and snap to the edge.
        region = new LayoutRegion(
            width,
            height,
            new Thickness(Math.Max(0, x), Math.Max(0, y), 0, 0),
            HorizontalAlignment.Left,
            VerticalAlignment.Top);
        return true;
    }

    private static bool TryReadInt(JsonElement element, string name, out int value)
    {
        value = 0;
        return element.TryGetProperty(name, out var property)
            && property.ValueKind == JsonValueKind.Number
            && property.TryGetInt32(out value);
    }
}
