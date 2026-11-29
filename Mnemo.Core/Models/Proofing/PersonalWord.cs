using System;

namespace Mnemo.Core.Models.Proofing;

/// <param name="Language">Null means every language.</param>
public sealed record PersonalWord(string Word, string? Language, DateTimeOffset AddedAt);
