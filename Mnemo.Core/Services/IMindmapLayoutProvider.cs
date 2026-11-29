using System.Collections.Generic;
using Mnemo.Core.Models.Mindmap;

namespace Mnemo.Core.Services;

/// <summary>A provider must be pure so the service can run it off the UI thread.</summary>
public interface IMindmapLayoutProvider
{
    string Id { get; }

    /// <summary>Must not mutate the snapshot.</summary>
    IReadOnlyDictionary<string, LayoutPosition> Compute(LayoutSnapshot snapshot);
}
