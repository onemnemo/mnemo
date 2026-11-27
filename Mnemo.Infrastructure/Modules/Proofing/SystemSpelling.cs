using System;
using Mnemo.Core.Models.Proofing;

namespace Mnemo.Infrastructure.Modules.Proofing;

/// <summary>What the Windows and macOS engines have in common.</summary>
internal static class SystemSpelling
{
    /// <summary>How long a read of the system's language list is reused.</summary>
    public static readonly TimeSpan LanguageCacheLifetime = TimeSpan.FromSeconds(10);

    /// <summary>The issue for one misspelled token. The system checker supplies no rule and no fixes up front.</summary>
    public static ProofingIssue Issue(ProofingToken token, string word) => new(
        token.Start,
        token.End,
        word,
        "spelling",
        "error",
        RuleId: null,
        TitleKey: null,
        MessageKey: null,
        Fixes: []);
}
