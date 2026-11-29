using System;
using Mnemo.Core.Models.Proofing;

namespace Mnemo.Infrastructure.Modules.Proofing;

internal static class SystemSpelling
{
    public static readonly TimeSpan LanguageCacheLifetime = TimeSpan.FromSeconds(10);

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
