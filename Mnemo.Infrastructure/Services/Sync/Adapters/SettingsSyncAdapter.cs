using System.Text.Json;
using System.Text.Json.Nodes;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Merge;

namespace Mnemo.Infrastructure.Services.Sync.Adapters;

/// <summary>
/// Syncs the portable preferences. Values are read and written as raw JSON so a setting keeps its exact stored form.
/// The settings cache is told after a write so open views see it.
/// </summary>
public sealed class SettingsSyncAdapter : ISyncPartialScanAdapter
{
    public const string KindName = "setting";

    /// <summary>
    /// The preferences that sync. Everything else stays on its device such as secrets, machine choices, update state,
    /// AI settings and the profile picture. A new synced preference only has to be added here.
    /// </summary>
    public static readonly IReadOnlyList<string> SyncedKeys = new[]
    {
        "User.DisplayName", "User.ProfileColour",
        "App.Language", "Appearance.Theme", "Appearance.Accent", "Appearance.Logo",
        "App.OpenTo", "App.ConfirmExit", "App.EnableToasts", "App.EnableGamification", "App.ReduceMotion",
        "Editor.AutoSave", "Editor.Width",
        "Proofing.Enabled", "Proofing.Language", "Proofing.Languages", "Proofing.NoteLanguages",
        "Proofing.NoteIgnores", "Proofing.PersonalWords",
        "Editor.SpellCheckLanguages", "Editor.SpellCheckCustomWordsByLanguage",
        "Markdown.BlockSpacing", "Markdown.LineHeight", "Markdown.LetterSpacing", "Markdown.FontSize",
        "Markdown.CodeFontSize", "Markdown.MathFontSize", "Markdown.RenderMath",
        "Mindmap.MinimapVisibility", "Mindmap.ToolbarEdge", "Mindmap.ToolNodeStyle", "Mindmap.ToolConnector",
        "Mindmap.GridType", "Mindmap.GridSize", "Mindmap.GridDotSize", "Mindmap.GridOpacity",
        "overview_layout_v2", "overview_dashboard_layout",
    };

    private static readonly HashSet<string> Allowed = new(SyncedKeys, StringComparer.Ordinal);

    /// <summary>Whether a change to <paramref name="key"/> is worth a sync hint.</summary>
    public static bool IsSynced(string key) => Allowed.Contains(key);

    private readonly IStorageProvider _storage;
    private readonly ISettingsCacheInvalidator _cache;

    public SettingsSyncAdapter(IStorageProvider storage, ISettingsCacheInvalidator cache)
    {
        _storage = storage;
        _cache = cache;
    }

    public string Kind => KindName;

    public int SchemaVersion => 1;

    public int Tier => 0;

    public async Task<IReadOnlyList<SyncEntity>> ScanAsync(CancellationToken cancellationToken)
    {
        var found = new List<SyncEntity>();
        foreach (var key in SyncedKeys)
        {
            var body = await ReadAsync(key).ConfigureAwait(false);
            if (body is not null)
                found.Add(new SyncEntity(key, body));
        }
        return found;
    }

    public async Task<IReadOnlyList<SyncEntity>> ScanAsync(IReadOnlySet<string> entityIds, CancellationToken cancellationToken)
    {
        var found = new List<SyncEntity>();
        foreach (var key in SyncedKeys.Where(entityIds.Contains))
        {
            if (await ReadAsync(key).ConfigureAwait(false) is { } body)
                found.Add(new SyncEntity(key, body));
        }
        return found;
    }

    public async Task<SyncApplyResult> ApplyAsync(string entityId, string? body, string? expectedLocalBody, CancellationToken cancellationToken)
    {
        // A key this build does not sync is accepted but not written. A preference from a newer build then does not
        // block the run.
        if (!IsSynced(entityId))
            return new SyncApplyResult(SyncApplyStatus.Applied, body);

        if (await ReadAsync(entityId).ConfigureAwait(false) != expectedLocalBody)
            return new SyncApplyResult(SyncApplyStatus.Stale);

        if (body is null)
        {
            var deleted = await _storage.DeleteAsync(entityId).ConfigureAwait(false);
            if (!deleted.IsSuccess)
                throw new InvalidOperationException(deleted.ErrorMessage ?? $"Could not remove the setting '{entityId}'.", deleted.Exception);
        }
        else
        {
            var value = JsonDocument.Parse(body).RootElement.Clone();
            var saved = await _storage.SaveAsync(entityId, value).ConfigureAwait(false);
            if (!saved.IsSuccess)
                throw new InvalidOperationException(saved.ErrorMessage ?? $"Could not save the setting '{entityId}'.", saved.Exception);
        }
        _cache.Invalidate(entityId);
        return new SyncApplyResult(SyncApplyStatus.Applied, await ReadAsync(entityId).ConfigureAwait(false));
    }

    public string Merge(SyncMergeInput input)
    {
        var local = JsonNode.Parse(input.LocalBody);
        var remote = JsonNode.Parse(input.RemoteBody);
        var localWins = Hlc.Compare(input.LocalHlc, input.RemoteHlc) > 0;

        if (local is JsonObject && remote is JsonObject)
            return JsonMerge.MergeObject(input.BaseBody, input.LocalBody, input.LocalHlc, input.RemoteBody, input.RemoteHlc);
        if (local is JsonArray l && remote is JsonArray r && IsScalarList(l) && IsScalarList(r))
            return MergeLists(input.BaseBody is null ? null : JsonNode.Parse(input.BaseBody) as JsonArray, l, r, localWins);
        return localWins ? input.LocalBody : input.RemoteBody;
    }

    /// <summary>
    /// Merges lists such as personal words. An item added on either side stays. An item of the base that either side
    /// removed is gone. The order is that of the newer side.
    /// </summary>
    private static string MergeLists(JsonArray? baseList, JsonArray local, JsonArray remote, bool localWins)
    {
        var primary = localWins ? local : remote;
        var secondary = localWins ? remote : local;
        var baseItems = baseList?.Select(n => n!.ToJsonString()).ToHashSet(StringComparer.Ordinal) ?? new HashSet<string>(StringComparer.Ordinal);
        var localItems = local.Select(n => n!.ToJsonString()).ToHashSet(StringComparer.Ordinal);
        var remoteItems = remote.Select(n => n!.ToJsonString()).ToHashSet(StringComparer.Ordinal);
        var removed = baseItems.Where(i => !localItems.Contains(i) || !remoteItems.Contains(i)).ToHashSet(StringComparer.Ordinal);

        var merged = new JsonArray();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var node in primary.Concat(secondary))
        {
            var text = node!.ToJsonString();
            if (!removed.Contains(text) && seen.Add(text))
                merged.Add(node.DeepClone());
        }
        return merged.ToJsonString();
    }

    private static bool IsScalarList(JsonArray array) => array.All(n => n is JsonValue);

    /// <summary>
    /// The stored value as canonical JSON. Null when nothing is stored. Throws when it cannot be read because null
    /// would be sent as a delete.
    /// </summary>
    private async Task<string?> ReadAsync(string key)
    {
        var loaded = await _storage.LoadAsync<JsonElement?>(key).ConfigureAwait(false);
        if (loaded.IsSuccess)
            return loaded.Value is { ValueKind: not JsonValueKind.Null } element ? JsonMerge.Canonicalize(element.GetRawText()) : null;
        if (loaded.Exception is not null)
            throw new InvalidOperationException($"Could not read the setting '{key}'.", loaded.Exception);
        return null;
    }
}
