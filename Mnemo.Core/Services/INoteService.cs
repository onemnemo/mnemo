using System.Collections.Generic;
using System.Threading.Tasks;
using Mnemo.Core.Models;

namespace Mnemo.Core.Services;

public interface INoteService
{
    Task<IEnumerable<Note>> GetAllNotesAsync();

    /// <summary>Notes in the trash are left out.</summary>
    Task<IReadOnlyList<NoteSummary>> GetAllNoteSummariesAsync();

    Task<Note?> GetNoteAsync(string noteId);

    Task<Result> SaveNoteAsync(Note note);

    Task<Result> DeleteNoteAsync(string noteId);
}
