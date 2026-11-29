using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Services.Notes.Persistence;

public interface INoteSearchSource
{
    /// <summary>Raised after a write commits.</summary>
    event Action<string>? NotesChanged;

    /// <summary>Includes held notes in index order.</summary>
    Task<IReadOnlyList<string>> ReadNoteIdsAsync(CancellationToken cancellationToken = default);

    /// <summary>Leaves out any id with no readable row.</summary>
    Task<IReadOnlyDictionary<string, Note>> ReadNotesAsync(IReadOnlyList<string> noteIds, CancellationToken cancellationToken = default);
}
