using System.Collections.Generic;
using System.Linq;
using Mnemo.Core.Models;

namespace Mnemo.Core.Identity;

public static class BlockSids
{
    /// <summary>FNV-1a over the top-level sids in order. The editor computes the same value for a change it sends.</summary>
    public static uint HashOf(IEnumerable<Block> blocks) => HashOf(blocks.Select(block => block.Sid));

    public static uint HashOf(IEnumerable<string?> sids)
    {
        var hash = 2166136261u;
        unchecked
        {
            foreach (var sid in sids)
            {
                foreach (var c in sid ?? string.Empty)
                    hash = (hash ^ c) * 16777619u;
                hash = (hash ^ '/') * 16777619u;
            }
        }

        return hash;
    }

    /// <summary>Used by the migration. Refusing existing data would strand the note.</summary>
    public static bool Repair(IReadOnlyList<Block>? blocks, SidGenerator sids)
    {
        if (blocks is null || blocks.Count == 0)
            return false;

        var blocked = new HashSet<string>(StringComparer.Ordinal);
        CollectWellFormed(blocks, blocked);

        var claimed = new HashSet<string>(StringComparer.Ordinal);
        var changed = false;
        Walk(blocks);
        return changed;

        void Walk(IReadOnlyList<Block> level)
        {
            foreach (var block in level)
            {
                if (!Sid.IsWellFormedBlockSid(block.Sid) || !claimed.Add(block.Sid))
                {
                    block.Sid = sids.NextBlockSid(blocked);
                    blocked.Add(block.Sid);
                    claimed.Add(block.Sid);
                    changed = true;
                }

                if (block.Children is { Count: > 0 })
                    Walk(block.Children);
            }
        }
    }

    /// <summary>Refuses rather than rewrites a bad sid. Rewriting would break references the client holds.</summary>
    public static string? TryPrepareForCommit(IReadOnlyList<Block>? blocks, SidGenerator sids)
    {
        if (blocks is null || blocks.Count == 0)
            return null;

        var blocked = new HashSet<string>(StringComparer.Ordinal);
        CollectWellFormed(blocks, blocked);

        var claimed = new HashSet<string>(StringComparer.Ordinal);
        return Walk(blocks);

        string? Walk(IReadOnlyList<Block> level)
        {
            foreach (var block in level)
            {
                if (string.IsNullOrEmpty(block.Sid))
                {
                    block.Sid = sids.NextBlockSid(blocked);
                    blocked.Add(block.Sid);
                    claimed.Add(block.Sid);
                }
                else if (!Sid.IsWellFormedBlockSid(block.Sid))
                {
                    return $"block sid '{block.Sid}' is not a valid sid";
                }
                else if (!claimed.Add(block.Sid))
                {
                    return $"block sid '{block.Sid}' appears more than once";
                }

                if (block.Children is { Count: > 0 } && Walk(block.Children) is { } problem)
                    return problem;
            }

            return null;
        }
    }

    private static void CollectWellFormed(IReadOnlyList<Block> blocks, HashSet<string> into)
    {
        foreach (var block in blocks)
        {
            if (Sid.IsWellFormedBlockSid(block.Sid))
                into.Add(block.Sid);

            if (block.Children is { Count: > 0 })
                CollectWellFormed(block.Children, into);
        }
    }
}
