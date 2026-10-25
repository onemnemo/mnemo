using System.Globalization;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Services.Sync;

namespace Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;

internal sealed partial class FlashcardRowSyncAdapter
{
    private const int Chunk = 500;

    public Task<IReadOnlyList<SyncEntity>> ScanAsync(IReadOnlySet<string> entityIds, CancellationToken cancellationToken) =>
        ScanAsync(entityIds, new Dictionary<string, string>(), cancellationToken);

    public async Task<IReadOnlyList<SyncEntity>> ScanAsync(
        IReadOnlySet<string> entityIds, IReadOnlyDictionary<string, string> lastKnownBodies, CancellationToken cancellationToken)
    {
        var ids = entityIds.Order(StringComparer.Ordinal).ToList();
        var (entities, live, looked) = await _store.ReadAsync(async (conn, ct) =>
        {
            var found = new List<SyncEntity>();
            var parentIds = _spec.Parents.ToDictionary(p => p.Column, _ => new HashSet<string>(StringComparer.Ordinal), StringComparer.Ordinal);
            if (_spec.DirectDeletes)
            {
                // A row removed outright left no row to read its parents from, only its last synced body.
                foreach (var (id, body) in lastKnownBodies)
                {
                    if (!entityIds.Contains(id))
                        continue;
                    var row = Parse(body);
                    foreach (var parent in _spec.Parents)
                    {
                        if (ParentValue(parent, id, row) is { } parentId)
                            parentIds[parent.Column].Add(parentId);
                    }
                }
            }
            for (var offset = 0; offset < ids.Count; offset += Chunk)
            {
                var chunk = ids.Skip(offset).Take(Chunk).ToList();
                await using (var cmd = conn.CreateCommand())
                {
                    cmd.CommandText = $"{Select()} WHERE t.{_spec.IdColumn} IN ({InList(cmd, chunk)}) AND {_spec.Live("t")};";
                    await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
                    while (await reader.ReadAsync(ct).ConfigureAwait(false))
                        found.Add(new SyncEntity(reader.GetString(0), Project(reader)));
                }

                if (!_spec.DirectDeletes || _spec.Parents.Count == 0)
                    continue;
                // Held rows too: a row the trash took is the one whose parent decides if the delete was direct.
                await using (var cmd = conn.CreateCommand())
                {
                    var columns = string.Join(", ", _spec.Parents.Select(p => "t." + p.Column));
                    cmd.CommandText = $"SELECT {columns} FROM {_spec.Table} t WHERE t.{_spec.IdColumn} IN ({InList(cmd, chunk)});";
                    await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
                    while (await reader.ReadAsync(ct).ConfigureAwait(false))
                    {
                        for (var i = 0; i < _spec.Parents.Count; i++)
                        {
                            if (!reader.IsDBNull(i))
                                parentIds[_spec.Parents[i].Column].Add(reader.GetString(i));
                        }
                    }
                }
            }

            var liveIds = new Dictionary<string, HashSet<string>>(StringComparer.Ordinal);
            if (_spec.DirectDeletes)
            {
                foreach (var parent in _spec.Parents)
                    liveIds[parent.Column] = await LiveAmongAsync(conn, ParentOf(parent), parentIds[parent.Column], ct).ConfigureAwait(false);
            }
            return (found, liveIds, parentIds);
        }, cancellationToken).ConfigureAwait(false);

        _liveParents = live;
        _checkedParents = looked;
        return entities.OrderBy(e => e.Id, StringComparer.Ordinal).ToList();
    }

    private static async Task<HashSet<string>> LiveAmongAsync(SqliteConnection conn, FlashcardTableSpec spec, HashSet<string> candidates, CancellationToken ct)
    {
        var live = new HashSet<string>(StringComparer.Ordinal);
        var all = candidates.ToList();
        for (var offset = 0; offset < all.Count; offset += Chunk)
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = $"SELECT t.{spec.IdColumn} FROM {spec.Table} t WHERE t.{spec.IdColumn} IN ({InList(cmd, all.Skip(offset).Take(Chunk))}) AND {spec.Live("t")};";
            await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
            while (await reader.ReadAsync(ct).ConfigureAwait(false))
                live.Add(reader.GetString(0));
        }
        return live;
    }

    /// <summary>Binds the ids as parameters and returns their names for an IN list.</summary>
    internal static string InList(SqliteCommand cmd, IEnumerable<string> ids)
    {
        var names = new List<string>();
        foreach (var id in ids)
        {
            var name = "$i" + names.Count.ToString(CultureInfo.InvariantCulture);
            cmd.Parameters.AddWithValue(name, id);
            names.Add(name);
        }
        return names.Count == 0 ? "NULL" : string.Join(", ", names);
    }
}
