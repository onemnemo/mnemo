namespace Mnemo.Core.Models.Trash;

public enum TrashRestoreOutcome
{
    Restored = 0,

    Missing = 1,

    Rooted = 2,

    /// <summary>The caller must pick a live destination and ask again.</summary>
    DestinationRequired = 3,

    /// <summary>Restore the blocking entry first.</summary>
    BlockedByContainer = 4,

    /// <summary>It stays held until whatever made it returns.</summary>
    NoLongerGenerated = 5
}
