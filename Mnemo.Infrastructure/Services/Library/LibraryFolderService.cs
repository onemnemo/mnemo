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
        string? id = null,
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

            var folderId = Blank(id) ?? Guid.NewGuid().ToString();
            var now = _time.GetUtcNow();
            var folder = new LibraryFolder(
                folderId,
                parent,
                trimmed,
                await LibraryFolderSql.NextSortOrderAsync(conn, tx, parent, ct).ConfigureAwait(false),
                now,
                now);

            return await LibraryFolderSql.UpsertAsync(conn, tx, folder, ct).ConfigureAwait(false) switch
            {
                LibraryFolderWrite.Written => Result<LibraryFolder>.Success(folder),
                LibraryFolderWrite.HeldByTrash => Result<LibraryFolder>.Failure($"Folder '{folderId}' is in the trash."),
                _ => Result<LibraryFolder>.Failure("A folder cannot be moved inside itself."),
            };
        }, cancellationToken);
    }

    public Task<Result> RenameAsync(string id, string name, CancellationToken cancellationToken = default)
    {
        var trimmed = name?.Trim();
        if (string.IsNullOrEmpty(trimmed))
            return Task.FromResult(Result.Failure("A folder name is required."));

        return _store.WriteAsync(async (conn, tx, ct) =>
        {
            var folder = await LibraryFolderSql.GetLiveAsync(conn, tx, id, ct).ConfigureAwait(false);
            if (folder is null)
                return Result.Failure($"No folder '{id}'.");

            await LibraryFolderSql.UpsertAsync(
                conn, tx, folder with { Name = trimmed, UpdatedAt = _time.GetUtcNow() }, ct).ConfigureAwait(false);
            return Result.Success();
        }, cancellationToken);
    }

    public Task<Result> UpdateAsync(string id, LibraryFolderUpdate update, CancellationToken cancellationToken = default)
    {
        var name = update.Name?.Trim();
        if (update.Name is not null && string.IsNullOrEmpty(name))
            return Task.FromResult(Result.Failure("A folder name is required."));

        var parent = Blank(update.ParentId);
        return _store.WriteAsync(async (conn, tx, ct) =>
        {
            var all = await LibraryFolderSql.ListLiveAsync(conn, tx, ct).ConfigureAwait(false);
            var folder = all.FirstOrDefault(f => f.Id == id);
            if (folder is null)
                return Result.Failure($"No folder '{id}'.");
            if (parent is not null && all.All(f => f.Id != parent))
                return Result.Failure($"No folder '{parent}'.");
            if (LibraryTree.IsSelfOrDescendant(all.ToDictionary(f => f.Id, f => f.ParentId, StringComparer.Ordinal), id, parent))
                return Result.Failure("A folder cannot be moved inside itself.");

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

            return Result.Success();
        }, cancellationToken);
    }

    public Task<Result> MoveAsync(string id, string? parentId, CancellationToken cancellationToken = default)
    {
        var parent = Blank(parentId);
        return _store.WriteAsync(async (conn, tx, ct) =>
        {
            var folder = await LibraryFolderSql.GetLiveAsync(conn, tx, id, ct).ConfigureAwait(false);
            if (folder is null)
                return Result.Failure($"No folder '{id}'.");
            if (parent is not null && await LibraryFolderSql.GetLiveAsync(conn, tx, parent, ct).ConfigureAwait(false) is null)
                return Result.Failure($"No folder '{parent}'.");

            var moved = folder with
            {
                ParentId = parent,
                SortOrder = await LibraryFolderSql.NextSortOrderAsync(conn, tx, parent, ct).ConfigureAwait(false),
                UpdatedAt = _time.GetUtcNow(),
            };

            return await LibraryFolderSql.UpsertAsync(conn, tx, moved, ct).ConfigureAwait(false) == LibraryFolderWrite.Written
                ? Result.Success()
                : Result.Failure("A folder cannot be moved inside itself.");
        }, cancellationToken);
    }

    public Task<Result> ReorderAsync(
        string? parentId,
        IReadOnlyList<string> orderedIds,
        CancellationToken cancellationToken = default)
    {
        var parent = Blank(parentId);
        return _store.WriteAsync(async (conn, tx, ct) =>
        {
            var siblings = (await LibraryFolderSql.ListLiveAsync(conn, tx, ct).ConfigureAwait(false))
                .Where(f => string.Equals(f.ParentId, parent, StringComparison.Ordinal))
                .ToList();

            var wanted = new HashSet<string>(orderedIds, StringComparer.Ordinal);
            if (wanted.Count != orderedIds.Count || wanted.Any(w => siblings.All(s => s.Id != w)))
                return Result.Failure("Every id must be a different live child of the parent.");

            var now = _time.GetUtcNow();
            var sequence = orderedIds
                .Select(w => siblings.First(s => s.Id == w))
                .Concat(siblings.Where(s => !wanted.Contains(s.Id)))
                .ToList();

            for (var i = 0; i < sequence.Count; i++)
            {
                if (sequence[i].SortOrder == i)
                    continue;
                await LibraryFolderSql.UpsertAsync(
                    conn, tx, sequence[i] with { SortOrder = i, UpdatedAt = now }, ct).ConfigureAwait(false);
            }

            return Result.Success();
        }, cancellationToken);
    }

    private static string? Blank(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
