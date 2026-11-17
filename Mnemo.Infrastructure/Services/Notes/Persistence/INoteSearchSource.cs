using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Services.Notes.Persistence;

/// <summary>What a cache of note text reads from storage.</summary>
public interface INoteSearchSource
{
    /// <summary>Raised after a write to a note commits, with that note's id.</summary>
    event Action<string>? NotesChanged;

    /// <summary>Every note id in the index, held ones included, in index order.</summary>
    Task<IReadOnlyList<string>> ReadNoteIdsAsync(CancellationToken cancellationToken = default);

    /// <summary>The stored notes for the given ids in one pass, keyed by id and leaving out any id with no readable row.</summary>
    Task<IReadOnlyDictionary<string, Note>> ReadNotesAsync(IReadOnlyList<string> noteIds, CancellationToken cancellationToken = default);
}
