using System.Collections.Generic;
using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Services.Notes.Pdf;

/// <summary>Callers resolve sub-page titles up front because the composer runs on one note at a time.</summary>
public static class NotePdfSubpages
{
    /// <summary>Returns sub-pages in document order without duplicates.</summary>
    public static IReadOnlyList<string> CollectReferencedNoteIds(Note note)
    {
        var ids = new List<string>();
        var seen = new HashSet<string>(System.StringComparer.Ordinal);
        Walk(NoteTypstDocumentComposer.GetOrderedBlocksForExport(note), ids, seen);
        return ids;
    }

    private static void Walk(IReadOnlyList<Block> blocks, List<string> ids, HashSet<string> seen)
    {
        foreach (var block in blocks)
        {
            if (block.Type == BlockType.Page
                && block.Payload is PagePayload page
                && !string.IsNullOrWhiteSpace(page.ReferenceNoteId)
                && seen.Add(page.ReferenceNoteId))
            {
                ids.Add(page.ReferenceNoteId);
            }

            if (block.Children is { Count: > 0 } children)
                Walk(children, ids, seen);
        }
    }
}
