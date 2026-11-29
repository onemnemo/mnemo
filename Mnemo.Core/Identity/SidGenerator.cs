using System;
using System.Collections.Generic;
using System.Text;

namespace Mnemo.Core.Identity;

public sealed class SidGenerator
{
    private const int CollisionsBeforeWidening = 8;

    private readonly Func<int, string> _candidateFactory;

    public SidGenerator(Func<int, string>? candidateFactory = null)
    {
        _candidateFactory = candidateFactory ?? RandomCandidate;
    }

    /// <summary>Add each result to taken before minting the next because a batch can collide with itself.</summary>
    public string Next(IReadOnlySet<string> taken, int length)
    {
        ArgumentNullException.ThrowIfNull(taken);
        if (length < 1)
            throw new ArgumentOutOfRangeException(nameof(length), length, "A sid needs at least one character.");

        var collisions = 0;

        while (true)
        {
            var candidate = _candidateFactory(length);
            if (!taken.Contains(candidate))
                return candidate;

            if (++collisions >= CollisionsBeforeWidening)
            {
                length++;
                collisions = 0;
            }
        }
    }

    public string NextBlockSid(IReadOnlySet<string> taken) => Next(taken, Sid.BlockLength);

    public string NextNoteSid(IReadOnlySet<string> taken) => Next(taken, Sid.NoteLength);

    public string NextMindmapSid(IReadOnlySet<string> taken) => Next(taken, Sid.MindmapLength);

    private static string RandomCandidate(int length)
    {
        var builder = new StringBuilder(length);
        for (var i = 0; i < length; i++)
            builder.Append(Sid.Alphabet[Random.Shared.Next(Sid.Alphabet.Length)]);
        return builder.ToString();
    }
}
