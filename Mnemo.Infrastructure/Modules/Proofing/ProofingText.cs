using System;
using System.Text;

namespace Mnemo.Infrastructure.Modules.Proofing;

/// <summary>Text handling the proofing engines share.</summary>
internal static class ProofingText
{
    /// <summary>Only the looked up copy is normalised because composing the text would shift every offset.</summary>
    internal static string Composed(string word)
    {
        try
        {
            return word.IsNormalized(NormalizationForm.FormC) ? word : word.Normalize(NormalizationForm.FormC);
        }
        catch (ArgumentException)
        {
            // Both calls refuse a lone surrogate. An earlier check range can cut one out of valid text.
            return word;
        }
    }
}
