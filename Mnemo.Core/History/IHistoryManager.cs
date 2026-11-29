using System;
using System.Threading.Tasks;

namespace Mnemo.Core.History;

public interface IHistoryManager
{
    bool CanUndo { get; }
    bool CanRedo { get; }

    Task UndoAsync();
    Task RedoAsync();

    /// <summary>The operation must already be applied. Clears the redo stack.</summary>
    void Push(IHistoryOperation operation);

    /// <summary>Batches must not nest.</summary>
    void BeginBatch(string description, OperationSource source);

    /// <summary>Does nothing when no operations were pushed.</summary>
    void CommitBatch();

    void DiscardBatch();

    bool IsBatching { get; }

    void Clear();

    /// <summary>Raised after Clear so hosts can release resources such as stored image files.</summary>
    event Action? Cleared;

    event Action? StateChanged;
}
