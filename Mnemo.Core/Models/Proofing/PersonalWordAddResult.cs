namespace Mnemo.Core.Models.Proofing;

/// <summary>Every outcome but Added leaves the stored list as it was.</summary>
public enum PersonalWordAddResult
{
    Added,

    AlreadyPresent,

    /// <summary>Storing it would look like it worked and change nothing.</summary>
    NotCheckable,

    LimitReached
}
