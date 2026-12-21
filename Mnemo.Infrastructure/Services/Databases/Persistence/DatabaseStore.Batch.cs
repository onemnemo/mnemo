using System.Text.Json;
using Mnemo.Core.Identity;
using Mnemo.Core.Models;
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

    /// <summary>Stands for a refusal inside the write so the transaction rolls back, then becomes the result.</summary>
    private sealed class BatchRefused(DatabaseFailureKind kind, string message, string code) : Exception(message)
    {
        public DatabaseFailureKind Kind { get; } = kind;

        public string Code { get; } = code;
    }

    /// <inheritdoc />
    public async Task<DatabaseResult<DatabaseBatchResult>> ApplyBatchAsync(string databaseId, DatabaseBatch batch, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(databaseId);
        ArgumentNullException.ThrowIfNull(batch);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        var wrote = false;
        DatabaseResult<DatabaseBatchResult> result;
        try
        {
            result = await _notes.WriteSharedAsync(async write =>
            {
                var applied = await new BatchRun(write, databaseId, batch, _time.GetUtcNow()).RunAsync().ConfigureAwait(false);
                wrote = applied.IsSuccess && applied.Value!.Changed;
                return applied.IsSuccess ? DatabaseResult<DatabaseBatchResult>.Success(applied.Value!.Result) : DatabaseResult<DatabaseBatchResult>.Fail(applied.Failure!.Kind, applied.Failure.Message);
            }, cancellationToken).ConfigureAwait(false);
        }
        catch (BatchRefused refused)
        {
            return DatabaseResult<DatabaseBatchResult>.Fail(refused.Kind, refused.Message, refused.Code);
        }

        if (wrote)
            RaiseCommitted(databaseId);
        return result;
    }

    private sealed record Applied(DatabaseBatchResult Result, bool Changed);

    /// <summary>What the batch needs to know of one property.</summary>
    private sealed class PropertyState(DatabaseProperty? item, string? tag, bool deleted, bool raw)
    {
        public DatabaseProperty? Item { get; } = item;

        /// <summary>The value tag cells of this property carry, or null when the property stores none.</summary>
        public string? Tag { get; } = tag;

        public bool Deleted { get; } = deleted;

        public bool Raw { get; } = raw;

        /// <summary>Every option id in the list, deleted or not.</summary>
        public HashSet<string> OptionIds { get; } = new(StringComparer.Ordinal);

        /// <summary>Lower-cased name of each live option, first one wins.</summary>
        public Dictionary<string, string> LiveByName { get; } = new(StringComparer.OrdinalIgnoreCase);

        public List<SelectOption> Minted { get; } = [];
    }

    /// <summary>One batch in flight inside the write gate.</summary>
    private sealed class BatchRun
    {
        private readonly NoteCommitStore.SharedWrite _write;
        private readonly string _databaseId;
        private readonly DatabaseBatch _batch;
        private readonly bool _guarded;
        private readonly CancellationToken _ct;
        private readonly Dictionary<string, PropertyState> _props = new(StringComparer.Ordinal);
        private readonly List<BatchSkip> _skipped = [];
        private readonly List<BatchPrevious> _previous = [];
        private readonly DateTimeOffset _now;
        private int _implicitOptions;
        private StoredDatabase _stored = null!;

        public BatchRun(NoteCommitStore.SharedWrite write, string databaseId, DatabaseBatch batch, DateTimeOffset now)
        {
            _now = now;
            _write = write;
            _databaseId = databaseId;
            _batch = batch;
            _guarded = batch.Guarded;
            _ct = write.CancellationToken;
        }

        public async Task<DatabaseResult<Applied>> RunAsync()
        {
            if (await ReadDatabaseAsync(_write.Connection, _write.Transaction, _databaseId, _ct).ConfigureAwait(false) is not { } stored)
                return DatabaseResult<Applied>.Fail(DatabaseFailureKind.DatabaseMissing, $"Database {_databaseId} was not found.");
            _stored = stored;
            var record = stored.Record;

            Note? host = null;
            if (_batch.NewRows is { Rows.Count: > 0 })
            {
                host = await _write.GetHeadAsync(record.HostNoteId).ConfigureAwait(false);
                if (host is null || await _write.IsNoteHeldAsync(host.NoteId).ConfigureAwait(false))
                    return DatabaseResult<Applied>.Fail(DatabaseFailureKind.HostUnavailable, $"Host note {record.HostNoteId} is not available.");
            }

            ReadProperties(record);
            MintOptions();

            var now = _now;
            var held = await NoteCommitStore.ReadHeldNoteIdsAsync(_write.Connection, _write.Transaction, _ct).ConfigureAwait(false);
            var existing = await ReadRowsAsync([.. _batch.Writes.Select(w => w.NoteId)]).ConfigureAwait(false);

            var changedRows = new List<DatabaseRow>();
            var renames = new List<(string NoteId, string Title)>();
            var titleWrites = new List<(DatabaseRow Row, string Title)>();
            await using var update = _write.Connection.CreateCommand();
            update.Transaction = _write.Transaction;
            update.CommandText = "UPDATE DatabaseRows SET ValuesJson = $values, UpdatedAt = $updated WHERE NoteId = $note";
            update.Parameters.Add("$values", Microsoft.Data.Sqlite.SqliteType.Text);
            update.Parameters.Add("$updated", Microsoft.Data.Sqlite.SqliteType.Text);
            update.Parameters.Add("$note", Microsoft.Data.Sqlite.SqliteType.Text);

            var touchedRows = new List<DatabaseRow>();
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
                    if (proposed.Remove(propertyId) && Normal(old) is not null)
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
                    if (Normal(old) == Normal(cell))
                        continue;
                    proposed[propertyId] = cell!;
                    changes.Add((propertyId, old));
                }

                if (changes.Count > 0)
                {
                    var settled = SettleValues(before.Values, proposed);
                    var json = Keep(row.ValuesJson, CellValueCodec.EncodeValues(before.Values), CellValueCodec.EncodeValues(settled))!;
                    update.Parameters["$values"].Value = json;
                    update.Parameters["$updated"].Value = DatabaseSqlMap.Ts(now);
                    update.Parameters["$note"].Value = item.NoteId;
                    await update.ExecuteNonQueryAsync(_ct).ConfigureAwait(false);
                    foreach (var (propertyId, old) in changes)
                        _previous.Add(new BatchPrevious(item.NoteId, propertyId, old, null));
                    changedRows.Add(before with { Values = settled, UpdatedAt = now });
                }

                if (item.Title is { } title)
                {
                    if (item.HasExpectTitle && !string.Equals((before.Title ?? string.Empty).Trim(), (item.ExpectTitle ?? string.Empty).Trim(), StringComparison.Ordinal))
                        _skipped.Add(new BatchSkip(item.NoteId, TitlePropertyId, SkipChanged));
                    else if (title != before.Title)
                    {
                        renames.Add((item.NoteId, title));
                        titleWrites.Add((before, title));
                    }
                }
            }

            var renamed = renames.Count == 0
                ? (IReadOnlyList<string>)[]
                : await _write.RenameNotesAsync(renames).ConfigureAwait(false);
            var renamedSet = new HashSet<string>(renamed, StringComparer.Ordinal);
            foreach (var (row, _) in titleWrites)
            {
                if (renamedSet.Contains(row.NoteId))
                    _previous.Add(new BatchPrevious(row.NoteId, TitlePropertyId, null, row.Title));
                else
                    _skipped.Add(new BatchSkip(row.NoteId, TitlePropertyId, SkipMissing));
            }

            var created = new List<DatabaseRow>();
            if (_batch.NewRows is { Rows.Count: > 0 } newRows && host is not null)
            {
                created.AddRange(await CreateRowsAsync(record, host, newRows, now).ConfigureAwait(false));
            }

            DatabaseRecord? updatedRecord = null;
            if (_props.Values.Any(p => p.Minted.Count > 0))
                updatedRecord = await WriteMintedOptionsAsync(record, now).ConfigureAwait(false);

            var rows = new List<DatabaseRow>(changedRows.Count + created.Count);
            var inRows = new HashSet<string>(StringComparer.Ordinal);
            var stale = new List<string>();
            foreach (var row in changedRows)
            {
                inRows.Add(row.NoteId);
                if (renamedSet.Contains(row.NoteId))
                    stale.Add(row.NoteId);
                else
                    rows.Add(row);
            }

            stale.AddRange(renamedSet.Where(noteId => !inRows.Contains(noteId)));
            if (stale.Count > 0)
            {
                foreach (var fresh in (await ReadRowsAsync(stale).ConfigureAwait(false)).Values)
                    rows.Add(fresh.Row);
            }

            rows.AddRange(created);
            var changed = rows.Count > 0 || updatedRecord is not null;
            return DatabaseResult<Applied>.Success(new Applied(
                new DatabaseBatchResult(rows, [.. created.Select(r => r.NoteId)], _previous, _skipped, updatedRecord),
                changed));
        }

        // ---- Properties and options --------------------------------------------------------------

        private void ReadProperties(DatabaseRecord record)
        {
            foreach (var element in record.Properties)
            {
                if (element.Item is not { } property)
                    continue;

                var tag = PropertyTypes.ValueTagOf(property.Type);
                var state = new PropertyState(property, tag, property.Deleted == true, false);
                foreach (var option in (property.Config?.Options ?? []).Select(e => e.Item).OfType<SelectOption>())
                {
                    state.OptionIds.Add(option.Id);
                    if (option.Deleted != true && option.Name is { Length: > 0 } name)
                        state.LiveByName.TryAdd(name, option.Id);
                }

                _props.TryAdd(property.Id, state);
            }
        }

        /// <summary>Whether the id is a raw property element, which cannot be written.</summary>
        private bool IsRawProperty(string propertyId) =>
            _stored.Record.Properties.Any(e => e.Item is null && e.Raw is { ValueKind: JsonValueKind.Object } raw
                && raw.TryGetProperty("id", out var id) && id.ValueKind == JsonValueKind.String && id.GetString() == propertyId);

        /// <summary>Mints the options the batch asks for, in order.</summary>
        private void MintOptions()
        {
            if (_batch.NewOptions is null)
                return;

            var taken = DatabaseSchemaCodec.CollectIds(_stored.Record.Properties, _stored.Record.Views);
            taken.Add(TitlePropertyId);
            foreach (var (propertyId, requested) in _batch.NewOptions)
            {
                if (!_props.TryGetValue(propertyId, out var state) || state.Deleted || state.Tag is not (ValueTags.Select or ValueTags.Multi))
                {
                    Refuse(state is null || state.Deleted ? "unknown_property" : "database_cell_type", $"Options cannot be added to property '{propertyId}'.", string.Empty, propertyId, SkipDeleted);
                    continue;
                }

                foreach (var option in requested)
                {
                    if (state.LiveByName.TryGetValue(option.Name, out _))
                        continue;
                    Mint(state, option.Name, option.Color, taken);
                }
            }
        }

        private static string NewOptionId(HashSet<string> taken)
        {
            var id = new SidGenerator().Next(taken, ItemIdLength);
            taken.Add(id);
            return id;
        }

        private HashSet<string>? _taken;

        private string Mint(PropertyState state, string name, string? color, HashSet<string>? taken = null)
        {
            taken ??= _taken ??= TakenIds();
            var id = NewOptionId(taken);
            state.Minted.Add(new SelectOption(id) { Name = name, Color = color });
            state.OptionIds.Add(id);
            state.LiveByName[name] = id;
            return id;
        }

        private HashSet<string> TakenIds()
        {
            var taken = DatabaseSchemaCodec.CollectIds(_stored.Record.Properties, _stored.Record.Views);
            taken.Add(TitlePropertyId);
            foreach (var state in _props.Values)
            {
                foreach (var id in state.OptionIds)
                    taken.Add(id);
            }

            return taken;
        }

        private async Task<DatabaseRecord> WriteMintedOptionsAsync(DatabaseRecord record, DateTimeOffset now)
        {
            var properties = new List<Element<DatabaseProperty>>(record.Properties.Count);
            foreach (var element in record.Properties)
            {
                if (element.Item is { } property && _props.TryGetValue(property.Id, out var state) && state.Minted.Count > 0)
                {
                    var options = new List<Element<SelectOption>>(property.Config?.Options ?? []);
                    options.AddRange(state.Minted.Select(Element<SelectOption>.Of));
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

        // ---- Items --------------------------------------------------------------------------------

        /// <summary>
        /// Refuses the whole batch (unguarded) or skips the item (guarded). Returns false so a caller can
        /// <c>continue</c>.
        /// </summary>
        private bool Refuse(string code, string message, string noteId, string propertyId, string reason)
        {
            if (!_guarded)
                throw new BatchRefused(DatabaseFailureKind.BatchInvalid, message, code);
            _skipped.Add(new BatchSkip(noteId, propertyId, reason));
            return false;
        }

        /// <summary>Whether the property can take this write, and the stored cell is one this build writes.</summary>
        private bool CheckWritable(BatchWrite item, string propertyId, IReadOnlyDictionary<string, CellValue> stored, out PropertyState? state)
        {
            state = null;
            if (!_props.TryGetValue(propertyId, out var found))
            {
                return IsRawProperty(propertyId)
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
                // A stored cell this build cannot write is skipped in both modes: refusing the whole call for
                // one old cell would make a paste over a mixed table impossible.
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
            if (Normal(current) == Normal(expected))
                return true;

            _skipped.Add(new BatchSkip(item.NoteId, propertyId, SkipChanged));
            return false;
        }

        private static string? Normal(CellValue? cell) => CellValueCodec.Normalize(cell);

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

            if (++_implicitOptions > DatabaseBatch.MaxMintedOptions)
            {
                id = string.Empty;
                return Refuse("database_option_limit", $"A batch adds at most {DatabaseBatch.MaxMintedOptions} options.", noteId, propertyId, SkipOption);
            }

            id = Mint(state, name, null);
            return true;
        }

        // ---- Rows ---------------------------------------------------------------------------------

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

        private async Task<IReadOnlyList<DatabaseRow>> CreateRowsAsync(DatabaseRecord record, Note host, BatchNewRows newRows, DateTimeOffset now)
        {
            if (newRows.ViewId is { } viewId && !HasView(record, viewId))
                throw new BatchRefused(DatabaseFailureKind.ViewMissing, $"View {viewId} is not in database {_databaseId}.", "unknown_view");

            var slot = await ResolveSlotAsync(_write, _databaseId, newRows.AfterRowId, null, null, newRows.ViewId).ConfigureAwait(false);
            if (slot.Failure is { } failure)
                throw new BatchRefused(failure.Kind, failure.Message, "database_neighbour_missing");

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
                throw new BatchRefused(DatabaseFailureKind.RowTaken, $"Note {taken} already has a row.", "database_batch_invalid");
            var created = await _write.CreateNotesAsync(adopted).ConfigureAwait(false);
            if (!created.IsSuccess)
                throw new BatchRefused(DatabaseFailureKind.Other, created.ErrorMessage ?? "The notes could not be created.", "database_failed");

            var made = await InsertRowsAsync(_write, _databaseId, rows, slot, newRows.ViewId, now).ConfigureAwait(false);
            return made;
        }
    }
}
