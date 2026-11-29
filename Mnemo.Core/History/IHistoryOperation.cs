using System.Threading.Tasks;

namespace Mnemo.Core.History;

public enum OperationSource
{
    NotesEditor,
    MindmapEditor,
    AIAction
}

public interface IHistoryOperation
{
    string Description { get; }
    OperationSource Source { get; }
    Task ApplyAsync();
    Task RollbackAsync();
}
