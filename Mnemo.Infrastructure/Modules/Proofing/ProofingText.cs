using System;
using System.Text;

namespace Mnemo.Infrastructure.Modules.Proofing;

/// <summary>Text handling the proofing engines share.</summary>
internal static class ProofingText
{
    /// <summary>
    /// The composed (NFC) form of a word, for the dictionary lookup only.
    /// <para>
    /// A word list stores composed forms, so a decomposed one misses every entry and the whole word is
    /// reported as wrong. macOS hands out decomposed text on several paste and filename paths, which in
    /// Spanish underlines most of a pasted document. Only the looked-up copy is normalised, never the
    /// text the offsets index, because composing that would move every offset after the first accent.
    /// </para>
    /// </summary>
    internal static string Composed(string word)
    {
        try
        {
            return word.IsNormalized(NormalizationForm.FormC) ? word : word.Normalize(NormalizationForm.FormC);
        }
        catch (ArgumentException)
        {
            // Both calls refuse a string holding half a surrogate pair, which a range carried over from
            // an earlier check can slice out of otherwise valid text. The raw word is the right lookup:
            // it misses, which is the same answer as for any other word the list does not have. Keeping
            // the guard here rather than only at the caller means neither path depends on a tokenizer
            // invariant that lives in another file.
            return word;
        }
    }
}
