namespace Mnemo.Infrastructure.Modules.Proofing;

/// <summary>The priority each kind of engine answers with. The registry picks the highest for a language.</summary>
public static class ProofingEnginePriorities
{
    /// <summary>A dictionary the person imported, which beats the system checker.</summary>
    public const int Imported = 300;

    /// <summary>The system checker, above bundled dictionaries and below imported ones.</summary>
    public const int System = 200;

    /// <summary>A bundled dictionary, which only serves a language nothing else does.</summary>
    public const int Bundled = 100;
}
