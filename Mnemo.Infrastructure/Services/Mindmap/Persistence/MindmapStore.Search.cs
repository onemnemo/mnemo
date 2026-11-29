using System;
using System.Collections.Generic;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;

namespace Mnemo.Infrastructure.Services.Mindmap.Persistence;

public sealed partial class MindmapStore
{
    public Task<IReadOnlyList<MindmapSearchHit>> SearchAsync(string mapId, string query, int limit, CancellationToken cancellationToken = default)
    {
        var match = BuildMatchQuery(query);
        if (match is null)
            return Task.FromResult<IReadOnlyList<MindmapSearchHit>>(Array.Empty<MindmapSearchHit>());

        return ReadAsync<IReadOnlyList<MindmapSearchHit>>(async connection =>
        {
            await using var cmd = connection.CreateCommand();
            // Held maps keep their FTS rows so restoring needs no index rebuild and the join hides them.
            cmd.CommandText = """
                SELECT s.ElementId, s.Text FROM MindmapSearch s
                JOIN Mindmaps m ON m.Id = s.MapId
                WHERE s.MapId = $map AND s.Text MATCH $q AND m.TrashId IS NULL
                LIMIT $limit;
                """;
            cmd.Parameters.AddWithValue("$map", mapId);
            cmd.Parameters.AddWithValue("$q", match);
            cmd.Parameters.AddWithValue("$limit", limit <= 0 ? 50 : limit);

            var hits = new List<MindmapSearchHit>();
            await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
            while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
                hits.Add(new MindmapSearchHit(reader.GetString(0), reader.GetString(1)));

            return hits;
        }, cancellationToken);
    }

    public Task<IReadOnlyList<MindmapSearchMatch>> SearchAllAsync(string query, int limit, CancellationToken cancellationToken = default)
    {
        var match = BuildMatchQuery(query, anyToken: true);
        if (match is null)
            return Task.FromResult<IReadOnlyList<MindmapSearchMatch>>(Array.Empty<MindmapSearchMatch>());

        return ReadAsync<IReadOnlyList<MindmapSearchMatch>>(async connection =>
        {
            await using var cmd = connection.CreateCommand();
            // One row per map so the limit counts maps. Bare columns come from the MIN(rank) row.
            cmd.CommandText = """
                SELECT s.MapId, s.ElementId, s.Text, MIN(s.rank) FROM MindmapSearch s
                JOIN Mindmaps m ON m.Id = s.MapId
                WHERE s.Text MATCH $q AND m.TrashId IS NULL
                GROUP BY s.MapId
                LIMIT $limit;
                """;
            cmd.Parameters.AddWithValue("$q", match);
            cmd.Parameters.AddWithValue("$limit", limit <= 0 ? 200 : limit);

            var matches = new List<MindmapSearchMatch>();
            await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
            while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
                matches.Add(new MindmapSearchMatch(reader.GetString(0), reader.GetString(1), reader.GetString(2)));

            return matches;
        }, cancellationToken);
    }

    /// <summary>Null when there are no tokens.</summary>
    private static string? BuildMatchQuery(string query, bool anyToken = false)
    {
        if (string.IsNullOrWhiteSpace(query))
            return null;

        var tokens = query.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);

        var builder = new StringBuilder();
        foreach (var token in tokens)
        {
            // The FTS5 tokenizer turns a punctuation-only token into an empty phrase.
            if (!ContainsLetterOrDigit(token))
                continue;

            if (builder.Length > 0)
                builder.Append(anyToken ? " OR " : " ");
            builder.Append('"').Append(token.Replace("\"", "\"\"")).Append("\"*");
        }

        return builder.Length == 0 ? null : builder.ToString();
    }

    private static bool ContainsLetterOrDigit(string token)
    {
        foreach (var c in token)
        {
            if (char.IsLetterOrDigit(c))
                return true;
        }

        return false;
    }
}
