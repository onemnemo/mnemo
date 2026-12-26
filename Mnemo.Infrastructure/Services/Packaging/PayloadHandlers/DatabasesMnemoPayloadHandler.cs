using System.Text.Json;
using System.Text.Json.Serialization;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;

namespace Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;

/// <summary>
/// Databases and their rows. The notes payload carries the host and row notes and decides each database's id. This
/// payload therefore imports after it and only imports the databases it listed.
/// </summary>
public sealed class DatabasesMnemoPayloadHandler : IMnemoPayloadHandler
{
    private const string FileName = "databases.json";

    private const int PayloadSchemaVersion = 1;

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    private readonly IDatabaseStore _databases;
    private readonly IDatabaseImportPolicy? _import;

    /// <param name="import">Whether a package may bring databases in. Null means it always may.</param>
    public DatabasesMnemoPayloadHandler(IDatabaseStore databases, IDatabaseImportPolicy? import = null)
    {
        _databases = databases;
        _import = import;
    }

    public string PayloadType => "databases";

    public IReadOnlyCollection<string> ImportsAfter { get; } = ["notes"];

    public async Task<MnemoPayloadExportData> ExportAsync(MnemoPayloadExportContext context, CancellationToken cancellationToken = default)
    {
        var selected = SelectedNoteIds(context.Options.PayloadOptions);
        var hosts = await _databases.ListHostNoteIdsAsync(cancellationToken).ConfigureAwait(false);
        var candidates = hosts.Where(pair => selected is null || selected.Contains(pair.Value)).Select(pair => pair.Key).Order(StringComparer.Ordinal).ToList();
        // A database whose block left its host or whose host is in the trash is not part of any note. It stays
        // behind.
        var live = await _databases.ListLiveAsync(candidates, cancellationToken).ConfigureAwait(false);

        var payload = new PackagedDatabases();
        foreach (var id in candidates.Where(live.Contains))
        {
            cancellationToken.ThrowIfCancellationRequested();
            // Throws when the database cannot be read. A package that silently left it out would look complete.
            if (await _databases.GetAsync(id, cancellationToken).ConfigureAwait(false) is not { } database)
                continue;
            var rows = await _databases.ListRowsAsync(database.Id, cancellationToken).ConfigureAwait(false);
            var views = DatabaseSchemaCodec.CollectIds([], database.Views);
            payload.Databases.Add(PackagedDatabase.Of(database));
            payload.Rows.AddRange(rows
                .Where(r => selected is null || selected.Contains(r.NoteId))
                .Select(r => PackagedRow.Of(r, views)));
        }

        // A package without databases has no payload. An older version then does not list it as unknown content.
        if (payload.Databases.Count == 0)
            return new MnemoPayloadExportData { SchemaVersion = PayloadSchemaVersion, Files = new Dictionary<string, byte[]>() };

        return new MnemoPayloadExportData
        {
            ItemCount = payload.Databases.Count,
            SchemaVersion = PayloadSchemaVersion,
            Files = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase)
            {
                [FileName] = JsonSerializer.SerializeToUtf8Bytes(payload, JsonOptions),
            },
        };
    }

    public async Task<MnemoPayloadImportResult> ImportAsync(MnemoPayloadImportContext context, CancellationToken cancellationToken = default)
    {
        var result = new MnemoPayloadImportResult();
        if (context.Entry.SchemaVersion > PayloadSchemaVersion)
        {
            result.Warnings.Add(TransferWarning.Of("DatabasesPackageTooNew"));
            return result;
        }

        if (!context.Files.TryGetValue(FileName, out var bytes))
        {
            result.Warnings.Add(TransferWarning.Of("DatabasesPayloadMissingFile"));
            return result;
        }

        PackagedDatabases payload;
        try
        {
            payload = JsonSerializer.Deserialize<PackagedDatabases>(bytes, JsonOptions) ?? new PackagedDatabases();
        }
        catch (JsonException)
        {
            result.Warnings.Add(TransferWarning.Of("DatabasesPayloadUnreadable"));
            return result;
        }

        var decided = MnemoIdKinds.Of(context.RemappedIds, MnemoIdKinds.Databases);
        var listed = payload.Databases.Where(d => decided.ContainsKey(d.Id)).ToList();
        result.SkippedCount = payload.Databases.Count - listed.Count;
        if (listed.Count == 0)
            return result;

        if (_import is not null && !await _import.IsOpenAsync(cancellationToken).ConfigureAwait(false))
        {
            result.SkippedCount += listed.Count;
            result.Warnings.Add(TransferWarning.Of("PackageDatabasesSkipped"));
            return result;
        }

        var noteIds = MnemoIdKinds.Of(context.RemappedIds, MnemoIdKinds.Notes);
        var rowsByDatabase = payload.Rows.ToLookup(r => r.DatabaseId, StringComparer.Ordinal);
        foreach (var packaged in listed)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (!noteIds.TryGetValue(packaged.HostNoteId, out var hostId))
            {
                result.SkippedCount++;
                result.Warnings.Add(TransferWarning.Of("PackageDatabasesSkipped"));
                continue;
            }

            var skippedRows = false;
            DatabaseResult<DatabaseAttached> attached;
            try
            {
                var record = packaged.ToRecord(decided[packaged.Id], hostId);
                var rows = new List<AttachedRow>();
                foreach (var row in rowsByDatabase[packaged.Id])
                {
                    if (noteIds.TryGetValue(row.NoteId, out var storedId))
                        rows.Add(row.ToAttached(storedId));
                    else
                        skippedRows = true;
                }
                attached = await _databases.AttachAsync(record, rows, cancellationToken).ConfigureAwait(false);
            }
            // InvalidDataException when the database that would be replaced cannot be read.
            catch (Exception ex) when (ex is JsonException or InvalidDataException)
            {
                result.SkippedCount++;
                result.Warnings.Add(TransferWarning.Failed("DatabaseImportFailed", ex.Message, ("databaseTitle", DisplayTitle(packaged))));
                continue;
            }

            if (!attached.IsSuccess)
            {
                result.SkippedCount++;
                result.Warnings.Add(TransferWarning.Failed("DatabaseImportFailed", attached.ErrorMessage, ("databaseTitle", DisplayTitle(packaged))));
                continue;
            }

            result.ImportedCount++;
            if (skippedRows || attached.Value is { Skipped: > 0 })
                result.Warnings.Add(TransferWarning.Of("PackageDatabaseRowsSkipped", ("databaseTitle", DisplayTitle(packaged))));
        }

        return result;
    }

    private static string DisplayTitle(PackagedDatabase database) =>
        string.IsNullOrWhiteSpace(database.Title) ? database.Id : database.Title;

    /// <summary>The note ids the export is narrowed to, or null for every note.</summary>
    private static HashSet<string>? SelectedNoteIds(IReadOnlyDictionary<string, object?> options)
    {
        if (!options.TryGetValue(MnemoPayloadOptionKeys.NoteIds, out var value) || value is null)
            return null;
        if (value is IEnumerable<string> ids)
            return new HashSet<string>(ids.Where(v => !string.IsNullOrWhiteSpace(v)), StringComparer.Ordinal);
        throw new ArgumentException($"Payload option '{MnemoPayloadOptionKeys.NoteIds}' must be a collection of ids.", nameof(options));
    }

    private sealed class PackagedDatabases
    {
        public List<PackagedDatabase> Databases { get; set; } = [];

        public List<PackagedRow> Rows { get; set; } = [];
    }

    /// <summary>
    /// A database as stored. The schema columns are kept as their stored JSON text so fields from a newer version
    /// come along.
    /// </summary>
    private sealed class PackagedDatabase
    {
        public string Id { get; set; } = string.Empty;

        public string HostNoteId { get; set; } = string.Empty;

        public string Placement { get; set; } = DatabaseNames.PlacementInline;

        public string Title { get; set; } = string.Empty;

        public JsonElement Properties { get; set; }

        public JsonElement Views { get; set; }

        public JsonElement? Extra { get; set; }

        public DateTimeOffset CreatedAt { get; set; }

        public DateTimeOffset UpdatedAt { get; set; }

        public static PackagedDatabase Of(DatabaseRecord record) => new()
        {
            Id = record.Id,
            HostNoteId = record.HostNoteId,
            Placement = record.Placement,
            Title = record.Title,
            Properties = DatabaseJson.Parse(DatabaseSchemaCodec.EncodeProperties(record.Properties)),
            Views = DatabaseJson.Parse(DatabaseSchemaCodec.EncodeViews(record.Views)),
            Extra = DatabaseSchemaCodec.EncodeExtra(record.Extra) is { } extra ? DatabaseJson.Parse(extra) : null,
            CreatedAt = record.CreatedAt,
            UpdatedAt = record.UpdatedAt,
        };

        public DatabaseRecord ToRecord(string id, string hostNoteId) =>
            new(
                id,
                hostNoteId,
                Placement,
                Title,
                DatabaseSchemaCodec.DecodeProperties(Properties.ValueKind == JsonValueKind.Undefined ? null : Properties.GetRawText()),
                DatabaseSchemaCodec.DecodeViews(Views.ValueKind == JsonValueKind.Undefined ? null : Views.GetRawText()),
                CreatedAt,
                UpdatedAt)
            {
                Extra = DatabaseSchemaCodec.DecodeExtra(Extra?.GetRawText()),
            };
    }

    private sealed class PackagedRow
    {
        public string NoteId { get; set; } = string.Empty;

        public string DatabaseId { get; set; } = string.Empty;

        public string SortKey { get; set; } = string.Empty;

        /// <summary>The row's keys by view id. Left out when it has none. An older version ignores it.</summary>
        public JsonElement? Orders { get; set; }

        public JsonElement Values { get; set; }

        public JsonElement? Extra { get; set; }

        public DateTimeOffset UpdatedAt { get; set; }

        public static PackagedRow Of(DatabaseRow row, IReadOnlySet<string> views) => new()
        {
            NoteId = row.NoteId,
            DatabaseId = row.DatabaseId,
            SortKey = row.SortKey,
            Orders = row.OrdersIn(views) is { Count: > 0 } orders ? JsonSerializer.SerializeToElement(orders) : null,
            Values = DatabaseJson.Parse(CellValueCodec.EncodeValues(row.Values)),
            Extra = DatabaseSchemaCodec.EncodeExtra(row.Extra) is { } extra ? DatabaseJson.Parse(extra) : null,
            UpdatedAt = row.UpdatedAt,
        };

        public AttachedRow ToAttached(string noteId) =>
            new(noteId, SortKey, CellValueCodec.DecodeValues(Values.ValueKind == JsonValueKind.Undefined ? "{}" : Values.GetRawText()), UpdatedAt)
            {
                Extra = DatabaseSchemaCodec.DecodeExtra(Extra?.GetRawText()),
                Orders = ReadOrders(),
            };

        /// <summary>The keys that are text. The store drops the ones it cannot use.</summary>
        private Dictionary<string, string>? ReadOrders()
        {
            if (Orders is not { ValueKind: JsonValueKind.Object } orders)
                return null;

            var read = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var entry in orders.EnumerateObject())
            {
                if (entry.Value.ValueKind == JsonValueKind.String)
                    read[entry.Name] = entry.Value.GetString()!;
            }

            return read;
        }
    }
}
