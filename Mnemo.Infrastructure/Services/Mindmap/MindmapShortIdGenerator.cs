using System;
using System.Collections.Generic;
using System.Text;

namespace Mnemo.Infrastructure.Services.Mindmap;

/// <summary>Widens to 5 characters after repeated collisions. Every candidate is checked against the live set.</summary>
public sealed class MindmapShortIdGenerator
{
    private const string Alphabet = "0123456789abcdefghijklmnopqrstuvwxyz";
    private const int BaseLength = 4;
    private const int WidenedLength = 5;

    private const int CollisionsBeforeWidening = 8;

    private readonly Func<int, string> _candidateFactory;

    public MindmapShortIdGenerator(Func<int, string>? candidateFactory = null)
    {
        _candidateFactory = candidateFactory ?? RandomCandidate;
    }

    /// <summary>Callers must add each returned id to the set before asking for the next.</summary>
    public string Next(IReadOnlySet<string> existingIds)
    {
        ArgumentNullException.ThrowIfNull(existingIds);

        var length = BaseLength;
        var collisions = 0;

        while (true)
        {
            var candidate = _candidateFactory(length);
            if (!existingIds.Contains(candidate))
                return candidate;

            if (++collisions >= CollisionsBeforeWidening && length < WidenedLength)
            {
                length = WidenedLength;
                collisions = 0;
            }
        }
    }

    private static string RandomCandidate(int length)
    {
        var builder = new StringBuilder(length);
        for (var i = 0; i < length; i++)
            builder.Append(Alphabet[Random.Shared.Next(Alphabet.Length)]);
        return builder.ToString();
    }
}
