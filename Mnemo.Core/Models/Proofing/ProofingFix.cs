namespace Mnemo.Core.Models.Proofing;

/// <param name="Replacement">Empty deletes the span.</param>
/// <param name="Label">Null shows the replacement.</param>
public sealed record ProofingFix(string Replacement, string? Label);
