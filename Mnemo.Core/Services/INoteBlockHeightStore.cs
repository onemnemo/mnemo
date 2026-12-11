using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;

namespace Mnemo.Core.Services;

/// <summary>One measured top-level block. Hash identifies the content that was measured.</summary>
public readonly record struct BlockHeightRow(string Sid, long Hash, double Height);

/// <summary>
/// Measured block heights for one device. They are never synced or stored in the note because they depend on the
/// engine and the column width.
/// </summary>
public interface INoteBlockHeightStore
{
    /// <summary>
    /// Null when the note does not exist or is in the trash. Rows for blocks the note no longer
    /// has are removed before the result is returned.
    /// </summary>
    Task<IReadOnlyList<BlockHeightRow>?> ReadBlockHeightsAsync(string noteId, int profile, int widthPx, CancellationToken cancellationToken = default);

    /// <summary>
    /// Upserts the rows and keeps the three most recently measured widths per block.
    /// False when the note does not exist or is in the trash.
    /// </summary>
    Task<bool> WriteBlockHeightsAsync(string noteId, int profile, int widthPx, IReadOnlyList<BlockHeightRow> rows, long measuredAtMs, CancellationToken cancellationToken = default);
}
