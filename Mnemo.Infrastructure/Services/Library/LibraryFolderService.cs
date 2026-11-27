using Mnemo.Core.Models;
using Mnemo.Core.Models.Library;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Library;

/// <inheritdoc />
public sealed class LibraryFolderService : ILibraryFolderService
{
    private readonly LibraryStore _store;
    private readonly TimeProvider _time;

    public LibraryFolderService(LibraryStore store, TimeProvider? time = null)
    {
        _store = store;
        _time = time ?? TimeProvider.System;
    }

    public Task<IReadOnlyList<LibraryFolder>> ListAsync(CancellationToken cancellationToken = default) =>
        _store.ReadAsync((conn, ct) => LibraryFolderSql.ListLiveAsync(conn, null, ct), cancellationToken);

    public Task<LibraryFolder?> GetAsync(string id, CancellationToken cancellationToken = default) =>
        _store.ReadAsync((conn, ct) => LibraryFolderSql.GetLiveAsync(conn, null, id, ct), cancellationToken);

    public Task<Result<LibraryFolder>> CreateAsync(
        string name,
        string? parentId,
        CancellationToken cancellationToken = default)
    {
        var trimmed = name?.Trim();
        if (string.IsNullOrEmpty(trimmed))
            return Task.FromResult(Result<LibraryFolder>.Failure("A folder name is required."));

        var parent = Blank(parentId);
        return _store.WriteAsync(async (conn, tx, ct) =>
        {
            if (parent is not null && await LibraryFolderSql.GetLiveAsync(conn, tx, parent, ct).ConfigureAwait(false) is null)
                return Result<LibraryFolder>.Failure($"No folder '{parent}'.");

            var folderId = Guid.NewGuid().ToString();
            var now = _time.GetUtcNow();
            var folder = new LibraryFolder(
                folderId,
                parent,
                trimmed,
                await LibraryFolderSql.NextSortOrderAsync(conn, tx, parent, ct).ConfigureAwait(false),
                now,
                now);

            return await LibraryFolderSql.UpsertAsync(conn, tx, folder, ct).ConfigureAwait(false) == LibraryFolderWrite.Written
                ? Result<LibraryFolder>.Success(folder)
                : Result<LibraryFolder>.Failure($"Folder '{folderId}' could not be written.");
        }, cancellationToken);
    }

    public Task<LibraryFolderUpdateResult> UpdateAsync(string id, LibraryFolderUpdate update, CancellationToken cancellationToken = default)
    {
        var name = update.Name?.Trim();
        var parent = Blank(update.ParentId);
        return _store.WriteAsync(async (conn, tx, ct) =>
        {
            var all = await LibraryFolderSql.ListLiveAsync(conn, tx, ct).ConfigureAwait(false);
            var folder = all.FirstOrDefault(f => f.Id == id);
            if (folder is null)
                return LibraryFolderUpdateResult.NotFound;
            if (update.Name is not null && string.IsNullOrEmpty(name))
                return LibraryFolderUpdateResult.InvalidName;
            if (parent is not null && all.All(f => f.Id != parent))
                return LibraryFolderUpdateResult.UnknownParent;
            if (LibraryTree.IsSelfOrDescendant(all.ToDictionary(f => f.Id, f => f.ParentId, StringComparer.Ordinal), id, parent))
                return LibraryFolderUpdateResult.WouldLoop;

            var now = _time.GetUtcNow();
            var sameParent = string.Equals(folder.ParentId, parent, StringComparison.Ordinal);
            var siblings = all
                .Where(f => string.Equals(f.ParentId, parent, StringComparison.Ordinal) && f.Id != id)
                .ToList();

            var edited = folder with { Name = name ?? folder.Name, ParentId = parent, UpdatedAt = now };
            var writes = new List<LibraryFolder>();
            if (update.Order is null && sameParent)
            {
                writes.Add(edited);
            }
            else
            {
                var position = update.Order is { } wanted ? Math.Clamp(wanted, 0, siblings.Count) : siblings.Count;
                siblings.Insert(position, edited);
                for (var i = 0; i < siblings.Count; i++)
                {
                    if (siblings[i].Id == id || siblings[i].SortOrder != i)
                        writes.Add(siblings[i] with { SortOrder = i, UpdatedAt = siblings[i].Id == id ? now : siblings[i].UpdatedAt });
                }
            }

            foreach (var write in writes)
            {
                if (await LibraryFolderSql.UpsertAsync(conn, tx, write, ct).ConfigureAwait(false) != LibraryFolderWrite.Written)
                    throw new InvalidOperationException($"Folder '{write.Id}' could not be written.");
            }

            return LibraryFolderUpdateResult.Updated;
        }, cancellationToken);
    }

    private static string? Blank(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
