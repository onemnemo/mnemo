using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models;

namespace Mnemo.Core.Services;

public interface INoteService
{
    Task<IEnumerable<Note>> GetAllNotesAsync();

    /// <summary>Notes in the trash are left out.</summary>
    Task<IReadOnlyList<NoteSummary>> GetAllNoteSummariesAsync();

    /// <summary>The order that puts a new note last in the folder, or at the root when it is null or empty. Notes in the trash are not counted.</summary>
    Task<int> GetNextNoteOrderAsync(string? folderId, CancellationToken cancellationToken = default);

    Task<Note?> GetNoteAsync(string noteId);

    Task<Result> SaveNoteAsync(Note note);

    Task<Result> DeleteNoteAsync(string noteId);
}
