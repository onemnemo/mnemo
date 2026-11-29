namespace Mnemo.Core.Models.Trash;

public enum TrashEntryState
{
    Prepared = 0,

    Held = 1,

    /// <summary>Retried until it succeeds and never released back to live data.</summary>
    Purging = 2
}
