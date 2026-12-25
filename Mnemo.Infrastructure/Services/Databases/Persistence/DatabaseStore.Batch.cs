using System.Text.Json;
using Mnemo.Core.Identity;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using static Mnemo.Infrastructure.Services.Databases.Model.DatabaseNames;

namespace Mnemo.Infrastructure.Services.Databases.Persistence;

public sealed partial class DatabaseStore
{
    private const int BatchReadChunk = 500;

    /// <summary>Reasons a batch item is left alone. They are part of the wire contract.</summary>
    private const string SkipMissing = "missing";
    private const string SkipHeld = "held";
    private const string SkipReadOnly = "readonly";
    private const string SkipChanged = "changed";
    private const string SkipDeleted = "deleted";
    private const string SkipOption = "option";

    /// <summary>Thrown inside the write so the transaction rolls back and then turned into the result.</summary>
    /// <param name="code">The code to answer with. The kind has one of its own when this is null.</param>
    private sealed class BatchRefused(DatabaseFailureKind kind, string message, string? code = null) : Exception(message)
    {
        public DatabaseFailureKind Kind { get; } = kind;

        public string? Code { get; } = code;
    }

    /// <inheritdoc />
    public async Task<DatabaseResult<DatabaseBatchResult>> ApplyBatchAsync(string databaseId, DatabaseBatch batch, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(databaseId);
        ArgumentNullException.ThrowIfNull(batch);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        DatabaseBatchResult result;
        try
        {
            result = await _notes.WriteSharedAsync(
                write => new BatchRun(write, databaseId, batch, _sids, _time.GetUtcNow()).RunAsync(),
                cancellationToken).ConfigureAwait(false);
        }
        catch (BatchRefused refused)
        {
            return DatabaseResult<DatabaseBatchResult>.Refuse(refused.Kind, refused.Message, refused.Code);
        }

        if (result.Rows.Count > 0 || result.Database is not null)
            RaiseCommitted(databaseId);
        return DatabaseResult<DatabaseBatchResult>.Success(result);
    }

    /// <summary>What the batch needs to know of one property.</summary>
    private sealed class PropertyState(string? tag, bool deleted)
    {
        /// <summary>The value tag cells of this property carry, or null when the property stores none.</summary>
        public string? Tag { get; } = tag;

        public bool Deleted { get; } = deleted;

        /// <summary>Every option id in the list, deleted or not.</summary>
        public HashSet<string> OptionIds { get; } = new(StringComparer.Ordinal);

        /// <summary>The live options by name, compared without case. The first of two with one name wins.</summary>
        public Dictionary<string, string> LiveByName { get; } = new(StringComparer.OrdinalIgnoreCase);

        public List<SelectOption> Added { get; } = [];
    }

    /// <summary>One batch in flight inside the write gate.</summary>
    private sealed class BatchRun
    {
        private readonly NoteCommitStore.SharedWrite _write;
        private readonly string _databaseId;
        private readonly DatabaseBatch _batch;
        private readonly CancellationToken _ct;
        private readonly Dictionary<string, PropertyState> _props = new(StringComparer.Ordinal);
        private readonly List<BatchSkip> _skipped = [];
        private readonly List<BatchPrevious> _previous = [];
        private readonly DateTimeOffset _now;
        private readonly SidGenerator _sids;
        private ItemIds? _ids;
        private int _implicitOptions;
        private StoredDatabase _stored = null!;

        public BatchRun(NoteCommitStore.SharedWrite write, string databaseId, DatabaseBatch batch, SidGenerator sids, DateTimeOffset now)
        {
            _sids = sids;
            _now = now;
            _write = write;
            _databaseId = databaseId;
            _batch = batch;
            _ct = write.CancellationToken;
        }

        public async Task<DatabaseBatchResult> RunAsync()
        {
            _stored = await ReadDatabaseAsync(_write.Connection, _write.Transaction, _databaseId, _ct).ConfigureAwait(false)
                ?? throw new BatchRefused(DatabaseFailureKind.DatabaseMissing, $"Database {_databaseId} was not found.");
            var record = _stored.Record;

            Note? host = null;
            if (_batch.NewRows is { Rows.Count: > 0 })
            {
                host = await _write.GetHeadAsync(record.HostNoteId).ConfigureAwait(false);
                if (host is null || await _write.IsNoteHeldAsync(host.NoteId).ConfigureAwait(false))
                    throw new BatchRefused(DatabaseFailureKind.HostUnavailable, $"Host note {record.HostNoteId} is not available.");
            }

            ReadProperties(record);
            AddOptions();

            var held = await NoteCommitStore.ReadHeldNoteIdsAsync(_write.Connection, _write.Transaction, _ct).ConfigureAwait(false);
            var existing = await ReadRowsAsync([.. _batch.Writes.Select(w => w.NoteId)]).ConfigureAwait(false);

            var changedRows = new List<DatabaseRow>();
            var titles = new List<(DatabaseRow Row, string Title)>();
            await using var update = _write.Connection.CreateCommand();
            update.Transaction = _write.Transaction;
            update.CommandText = "UPDATE DatabaseRows SET ValuesJson = $values, UpdatedAt = $updated WHERE NoteId = $note";
            update.Parameters.Add("$values", Microsoft.Data.Sqlite.SqliteType.Text);
            update.Parameters.Add("$updated", Microsoft.Data.Sqlite.SqliteType.Text);
            update.Parameters.Add("$note", Microsoft.Data.Sqlite.SqliteType.Text);

            foreach (var item in _batch.Writes)
            {
                _ct.ThrowIfCancellationRequested();
                if (!existing.TryGetValue(item.NoteId, out var row) || row.Row.DatabaseId != _databaseId)
                {
                    _skipped.Add(new BatchSkip(item.NoteId, string.Empty, SkipMissing));
                    continue;
                }

                if (held.ContainsKey(item.NoteId))
                {
                    _skipped.Add(new BatchSkip(item.NoteId, string.Empty, SkipHeld));
                    continue;
                }

                var before = row.Row;
                var proposed = new Dictionary<string, CellValue>(before.Values, StringComparer.Ordinal);
                var changes = new List<(string PropertyId, CellValue? Old)>();

                foreach (var propertyId in item.Clear ?? [])
                {
                    if (item.Set?.ContainsKey(propertyId) == true)
                        continue;
                    if (!CheckWritable(item, propertyId, before.Values, out _))
                        continue;
                    if (!ExpectHolds(item, propertyId, before.Values))
                        continue;
                    before.Values.TryGetValue(propertyId, out var old);
                    if (proposed.Remove(propertyId) && CellValueCodec.Normalize(old) is not null)
                        changes.Add((propertyId, old));
                }

                foreach (var (propertyId, input) in item.Set ?? new Dictionary<string, BatchCell>())
                {
                    if (!CheckWritable(item, propertyId, before.Values, out var state))
                        continue;
                    if (!ResolveCell(item.NoteId, propertyId, state!, input, out var cell))
                        continue;
                    if (!ExpectHolds(item, propertyId, before.Values))
                        continue;

                    before.Values.TryGetValue(propertyId, out var old);
                    if (CellValueCodec.Normalize(old) == CellValueCodec.Normalize(cell))
                        continue;
                    proposed[propertyId] = cell!;
                    changes.Add((propertyId, old));
                }

                if (changes.Count > 0)
                {
                    var stamp = Later(_now, before.UpdatedAt);
                    var next = CellsToStore(before.Values, proposed);
                    var json = Keep(row.ValuesJson, CellValueCodec.EncodeValues(before.Values), CellValueCodec.EncodeValues(next))!;
                    update.Parameters["$values"].Value = json;
                    update.Parameters["$updated"].Value = SqlTime.Write(stamp);
                    update.Parameters["$note"].Value = item.NoteId;
                    await update.ExecuteNonQueryAsync(_ct).ConfigureAwait(false);
                    foreach (var (propertyId, old) in changes)
                        _previous.Add(new BatchPrevious(item.NoteId, propertyId, old, null));
                    changedRows.Add(before with { Values = next, UpdatedAt = stamp });
                }

                if (item.Title is { } title)
                {
                    if (item.HasExpectTitle && !string.Equals((before.Title ?? string.Empty).Trim(), (item.ExpectTitle ?? string.Empty).Trim(), StringComparison.Ordinal))
                        _skipped.Add(new BatchSkip(item.NoteId, TitlePropertyId, SkipChanged));
                    else if (title != before.Title)
                        titles.Add((before, title));
                }
            }

            var renamed = titles.Count == 0
                ? []
                : (await _write.RenameNotesAsync([.. titles.Select(write => (write.Row.NoteId, write.Title))]).ConfigureAwait(false)).ToHashSet(StringComparer.Ordinal);
            foreach (var (row, _) in titles)
            {
                if (renamed.Contains(row.NoteId))
                    _previous.Add(new BatchPrevious(row.NoteId, TitlePropertyId, null, row.Title));
                else
                    _skipped.Add(new BatchSkip(row.NoteId, TitlePropertyId, SkipMissing));
            }

            var created = host is null ? [] : await CreateRowsAsync(record, host, _batch.NewRows!).ConfigureAwait(false);

            DatabaseRecord? updatedRecord = null;
            if (_props.Values.Any(p => p.Added.Count > 0))
                updatedRecord = await WriteAddedOptionsAsync(record, Later(_now, record.UpdatedAt)).ConfigureAwait(false);

            // A rename wrote the title and time of its row. Those are read again.
            List<DatabaseRow> rows =
            [
                .. changedRows.Where(row => !renamed.Contains(row.NoteId)),
                .. (await ReadRowsAsync([.. renamed]).ConfigureAwait(false)).Values.Select(row => row.Row),
                .. created,
            ];
            return new DatabaseBatchResult(rows, [.. created.Select(row => row.NoteId)], _previous, _skipped, updatedRecord);
        }

        private void ReadProperties(DatabaseRecord record)
        {
            foreach (var element in record.Properties)
            {
                if (element.Item is not { } property)
                    continue;

                var tag = PropertyTypes.ValueTagOf(property.Type);
                var state = new PropertyState(tag, property.Deleted == true);
                foreach (var option in (property.Config?.Options ?? []).Select(e => e.Item).OfType<SelectOption>())
                {
                    state.OptionIds.Add(option.Id);
                    if (option.Deleted != true && option.Name is { Length: > 0 } name)
                        state.LiveByName.TryAdd(name, option.Id);
                }

                _props.TryAdd(property.Id, state);
            }
        }

        /// <summary>Whether the id is a property this version cannot read.</summary>
        private bool IsUnreadable(string propertyId) =>
            _stored.Record.Properties.Any(element => element.RawId == propertyId);

        /// <summary>Adds the options the batch asks for, in order.</summary>
        private void AddOptions()
        {
            if (_batch.NewOptions is null)
                return;

            foreach (var (propertyId, requested) in _batch.NewOptions)
            {
                if (!_props.TryGetValue(propertyId, out var state) || state.Deleted || state.Tag is not (ValueTags.Select or ValueTags.Multi))
                {
                    Refuse(state is null || state.Deleted ? "unknown_property" : "database_cell_type", $"Options cannot be added to property '{propertyId}'.", string.Empty, propertyId, SkipDeleted);
                    continue;
                }

                foreach (var option in requested)
                {
                    if (!state.LiveByName.ContainsKey(option.Name))
                        AddOption(state, option.Name, option.Color);
                }
            }
        }

        private string AddOption(PropertyState state, string name, string? color)
        {
            _ids ??= new ItemIds(_sids, _stored.Record);
            var id = _ids.Next();
            state.Added.Add(new SelectOption(id) { Name = name, Color = color });
            state.OptionIds.Add(id);
            state.LiveByName[name] = id;
            return id;
        }

        private async Task<DatabaseRecord> WriteAddedOptionsAsync(DatabaseRecord record, DateTimeOffset now)
        {
            var properties = new List<Element<DatabaseProperty>>(record.Properties.Count);
            foreach (var element in record.Properties)
            {
                if (element.Item is { } property && _props.TryGetValue(property.Id, out var state) && state.Added.Count > 0)
                {
                    var options = new List<Element<SelectOption>>(property.Config?.Options ?? []);
                    options.AddRange(state.Added.Select(Element<SelectOption>.Of));
                    properties.Add(Element<DatabaseProperty>.Of(property with { Config = (property.Config ?? new PropertyConfig()) with { Options = options } }));
                }
                else
                {
                    properties.Add(element);
                }
            }

            var updated = record with { Properties = properties, UpdatedAt = now };
            var propertiesJson = Keep(_stored.PropertiesJson, DatabaseSchemaCodec.EncodeProperties(record.Properties), DatabaseSchemaCodec.EncodeProperties(properties))!;
            await using var cmd = _write.Connection.CreateCommand();
            cmd.Transaction = _write.Transaction;
            cmd.CommandText = DatabaseSqlMap.UpdateDatabaseSql;
            DatabaseSqlMap.BindDatabase(cmd, updated, propertiesJson, _stored.ViewsJson, _stored.ExtraJson, now);
            await cmd.ExecuteNonQueryAsync(_ct).ConfigureAwait(false);
            return updated;
        }

        /// <summary>
        /// Refuses the whole batch (unguarded) or skips the item (guarded). Returns false so a caller can
        /// <c>continue</c>.
        /// </summary>
        private bool Refuse(string code, string message, string noteId, string propertyId, string reason)
        {
            if (!_batch.Guarded)
                throw new BatchRefused(DatabaseFailureKind.BatchInvalid, message, code);
            _skipped.Add(new BatchSkip(noteId, propertyId, reason));
            return false;
        }

        /// <summary>
        /// Whether the property can take this write and the stored cell is one this version writes.
        /// </summary>
        private bool CheckWritable(BatchWrite item, string propertyId, IReadOnlyDictionary<string, CellValue> stored, out PropertyState? state)
        {
            state = null;
            if (!_props.TryGetValue(propertyId, out var found))
            {
                return IsUnreadable(propertyId)
                    ? Refuse("database_cell_readonly", $"The cell for property '{propertyId}' cannot be written.", item.NoteId, propertyId, SkipReadOnly)
                    : Refuse("unknown_property", $"No property '{propertyId}' in that database.", item.NoteId, propertyId, SkipDeleted);
            }

            if (found.Deleted)
                return Refuse("unknown_property", $"No property '{propertyId}' in that database.", item.NoteId, propertyId, SkipDeleted);
            if (found.Tag is null && propertyId == TitlePropertyId)
                return Refuse("database_cell_readonly", $"The cell for property '{propertyId}' cannot be written.", item.NoteId, propertyId, SkipReadOnly);
            if (found.Tag is null)
            {
                _skipped.Add(new BatchSkip(item.NoteId, propertyId, SkipReadOnly));
                return false;
            }
            if (stored.TryGetValue(propertyId, out var current) && current is RefCell or RawCell)
            {
                // A stored cell this version cannot write is skipped in both modes. Refusing the whole call for one
                // old cell would make a paste over a mixed table impossible.
                _skipped.Add(new BatchSkip(item.NoteId, propertyId, SkipReadOnly));
                return false;
            }

            state = found;
            return true;
        }

        private bool ExpectHolds(BatchWrite item, string propertyId, IReadOnlyDictionary<string, CellValue> stored)
        {
            if (item.Expect is null || !item.Expect.TryGetValue(propertyId, out var expected))
                return true;

            stored.TryGetValue(propertyId, out var current);
            if (CellValueCodec.Normalize(current) == CellValueCodec.Normalize(expected))
                return true;

            _skipped.Add(new BatchSkip(item.NoteId, propertyId, SkipChanged));
            return false;
        }

        /// <summary>Checks the cell's kind and options against the property, resolving names. False after a refusal or skip.</summary>
        private bool ResolveCell(string noteId, string propertyId, PropertyState state, BatchCell input, out CellValue? cell)
        {
            cell = null;
            var given = input.Cell;
            if (given is RefCell or RawCell)
                return Refuse("database_cell_readonly", $"The cell for property '{propertyId}' cannot be written.", noteId, propertyId, SkipReadOnly);
            if (CellValueCodec.TagOf(given) != state.Tag)
                return Refuse("database_cell_type", $"The cell for property '{propertyId}' must be a '{state.Tag}' cell.", noteId, propertyId, SkipReadOnly);

            switch (given)
            {
                case OptionCell option:
                {
                    var id = option.OptionId;
                    if (input.OptionNames is { Count: > 0 } names)
                    {
                        if (!ResolveName(state, names[0], noteId, propertyId, out id))
                            return false;
                    }
                    else if (id.Length > 0 && !state.OptionIds.Contains(id))
                    {
                        return Refuse("database_option_unknown", $"'{id}' is not an option of property '{propertyId}'.", noteId, propertyId, SkipOption);
                    }

                    cell = new OptionCell(option.Tag, id);
                    return true;
                }

                case MultiCell multi:
                {
                    var ids = new List<string>(multi.OptionIds.Count);
                    foreach (var id in multi.OptionIds)
                    {
                        if (!state.OptionIds.Contains(id))
                            return Refuse("database_option_unknown", $"'{id}' is not an option of property '{propertyId}'.", noteId, propertyId, SkipOption);
                        if (!ids.Contains(id))
                            ids.Add(id);
                    }

                    foreach (var name in input.OptionNames ?? [])
                    {
                        if (!ResolveName(state, name, noteId, propertyId, out var id))
                            return false;
                        if (!ids.Contains(id))
                            ids.Add(id);
                    }

                    cell = new MultiCell(ids);
                    return true;
                }

                default:
                    cell = given with { Extra = null };
                    return true;
            }
        }

        private bool ResolveName(PropertyState state, string name, string noteId, string propertyId, out string id)
        {
            name = name.Trim();
            if (name.Length == 0)
            {
                id = string.Empty;
                return Refuse("invalid_request", "An option name is required.", noteId, propertyId, SkipOption);
            }

            if (state.LiveByName.TryGetValue(name, out id!))
                return true;

            if (state.Tag == ValueTags.Status)
            {
                id = string.Empty;
                return Refuse("database_option_unknown", $"No status option named '{name}'.", noteId, propertyId, SkipOption);
            }

            if (++_implicitOptions > DatabaseBatch.MaxNewOptions)
            {
                id = string.Empty;
                return Refuse("database_option_limit", $"A batch adds at most {DatabaseBatch.MaxNewOptions} options.", noteId, propertyId, SkipOption);
            }

            id = AddOption(state, name, null);
            return true;
        }

        private async Task<Dictionary<string, StoredRow>> ReadRowsAsync(List<string> noteIds)
        {
            var rows = new Dictionary<string, StoredRow>(noteIds.Count, StringComparer.Ordinal);
            for (var offset = 0; offset < noteIds.Count; offset += BatchReadChunk)
            {
                _ct.ThrowIfCancellationRequested();
                var chunk = noteIds.Skip(offset).Take(BatchReadChunk).ToList();
                var orders = await ReadOrdersAsync(_write.Connection, _write.Transaction, _databaseId, chunk, _ct).ConfigureAwait(false);
                await using var cmd = _write.Connection.CreateCommand();
                cmd.Transaction = _write.Transaction;
                cmd.CommandText = $"SELECT {DatabaseSqlMap.RowColumns} FROM DatabaseRows WHERE NoteId IN (SELECT value FROM json_each($ids))";
                cmd.Parameters.AddWithValue("$ids", JsonSerializer.Serialize(chunk));
                await using var reader = await cmd.ExecuteReaderAsync(_ct).ConfigureAwait(false);
                while (await reader.ReadAsync(_ct).ConfigureAwait(false))
                {
                    var row = DatabaseSqlMap.ReadRow(reader);
                    rows[row.Row.NoteId] = row with { Row = WithOrders(row.Row, orders) };
                }
            }

            return rows;
        }

        private async Task<IReadOnlyList<DatabaseRow>> CreateRowsAsync(DatabaseRecord record, Note host, BatchNewRows newRows)
        {
            if (newRows.ViewId is { } viewId && !HasView(record, viewId))
                throw new BatchRefused(DatabaseFailureKind.ViewMissing, $"View {viewId} is not in database {_databaseId}.");

            var slot = await ResolveSlotAsync(_write, _databaseId, newRows.AfterRowId, null, null, newRows.ViewId).ConfigureAwait(false);
            if (slot.Failure is { } failure)
                throw new BatchRefused(failure.Kind, failure.Message);

            var rows = new List<NewRow>(newRows.Rows.Count);
            var notes = new List<Note>(newRows.Rows.Count);
            foreach (var input in newRows.Rows)
            {
                _ct.ThrowIfCancellationRequested();
                var cells = new Dictionary<string, CellValue>(StringComparer.Ordinal);
                foreach (var (propertyId, cell) in input.Set ?? new Dictionary<string, BatchCell>())
                {
                    if (!_props.TryGetValue(propertyId, out var state) || state.Deleted || state.Tag is null)
                    {
                        Refuse(state is null || state.Deleted ? "unknown_property" : "database_cell_readonly", $"Property '{propertyId}' cannot take a cell.", string.Empty, propertyId, SkipReadOnly);
                        continue;
                    }

                    if (ResolveCell(string.Empty, propertyId, state, cell, out var resolved) && resolved is { IsEmpty: false })
                        cells[propertyId] = resolved;
                }

                var withDefaults = PropertySettings.WithStatusDefaults(record, cells, input.Clear?.ToHashSet(StringComparer.Ordinal)) ?? cells;
                notes.Add(new Note { Title = input.Title ?? string.Empty });
                rows.Add(new NewRow(notes[^1], withDefaults));
            }

            var adopted = new List<Note>(notes.Count);
            Adopt(host, rows, adopted);
            if (await FirstRowOfAsync(_write, rows).ConfigureAwait(false) is { } taken)
                throw new BatchRefused(DatabaseFailureKind.RowTaken, $"Note {taken} already has a row.");
            var created = await _write.CreateNotesAsync(adopted).ConfigureAwait(false);
            if (!created.IsSuccess)
                throw new BatchRefused(DatabaseFailureKind.Other, created.ErrorMessage ?? "The notes could not be created.");

            return await InsertRowsAsync(_write, _databaseId, rows, slot, newRows.ViewId, _now).ConfigureAwait(false);
        }
    }
}
