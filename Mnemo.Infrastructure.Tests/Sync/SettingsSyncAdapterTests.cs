using System.Text.Json;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Sync.Tests;
using Mnemo.Sync;
using Mnemo.Infrastructure.Services.ProfileBackup;
using Mnemo.Infrastructure.Services.Sync.Adapters;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Sync;

public sealed class SettingsSyncAdapterTests
{
    private sealed class MemoryStorage : IStorageProvider
    {
        public Dictionary<string, string> Values { get; } = new();

        public bool FailReads { get; set; }

        /// <summary>Runs once, right after the next plain read.</summary>
        public Action? AfterRead { get; set; }

        public Task<Result> SaveAsync<T>(string key, T data)
        {
            Values[key] = JsonSerializer.Serialize(data);
            return Task.FromResult(Result.Success());
        }

        public Task<Result<T?>> LoadAsync<T>(string key)
        {
            if (FailReads)
                return Task.FromResult(Result<T?>.Failure("unreadable", new IOException("disk")));
            var read = Values.TryGetValue(key, out var json)
                ? Result<T?>.Success(JsonSerializer.Deserialize<T>(json))
                : Result<T?>.Failure("not stored");
            var edit = AfterRead;
            AfterRead = null;
            edit?.Invoke();
            return Task.FromResult(read);
        }

        public Task<Result> DeleteAsync(string key)
        {
            Values.Remove(key);
            return Task.FromResult(Result.Success());
        }

        public async Task<Result<bool>> ReplaceAsync(string key, JsonElement? value, Func<JsonElement?, bool> unchanged)
        {
            AfterRead?.Invoke();
            AfterRead = null;
            var stored = await LoadAsync<JsonElement?>(key);
            if (stored.Exception is not null)
                return Result<bool>.Failure("unreadable", stored.Exception);
            if (!unchanged(stored.Value))
                return Result<bool>.Success(false);
            await (value is { } next ? SaveAsync(key, next) : DeleteAsync(key));
            return Result<bool>.Success(true);
        }
    }

    private sealed class RecordingCache : ISettingsCacheInvalidator
    {
        public List<string> Invalidated { get; } = new();

        public void Invalidate(string key) => Invalidated.Add(key);
    }

    private readonly MemoryStorage _storage = new();
    private readonly RecordingCache _cache = new();

    private SettingsSyncAdapter Adapter() => new(_storage, _cache);

    [Fact]
    public void Only_portable_preferences_are_listed_and_never_secrets_notes_or_ai_data()
    {
        foreach (var key in SettingsSyncAdapter.SyncedKeys)
        {
            Assert.Equal(ProfileSettingClassification.Portable, ProfileBackupSettingsCatalog.Classify(key));
            Assert.False(key.StartsWith("AI.", StringComparison.Ordinal), key);
            Assert.False(key.StartsWith("note", StringComparison.Ordinal), key);
            Assert.False(key.StartsWith("Updates.", StringComparison.Ordinal), key);
        }
        Assert.DoesNotContain("chat_module_history", SettingsSyncAdapter.SyncedKeys);
        Assert.Equal(SettingsSyncAdapter.SyncedKeys.Count, SettingsSyncAdapter.SyncedKeys.Distinct().Count());
    }

    [Fact]
    public async Task A_scan_reports_the_stored_values_as_canonical_json()
    {
        _storage.Values["Appearance.Theme"] = "\"dark\"";
        _storage.Values["Editor.Width"] = "{\"b\":1,\"a\":2}";
        _storage.Values["Not.Synced"] = "1";

        var scanned = await Adapter().ScanAsync(default);

        Assert.Equal(2, scanned.Count);
        Assert.Equal("\"dark\"", scanned.Single(e => e.Id == "Appearance.Theme").Body);
        Assert.Equal("{\"a\":2,\"b\":1}", scanned.Single(e => e.Id == "Editor.Width").Body);
    }

    [Fact]
    public async Task An_unreadable_store_stops_the_scan_instead_of_looking_empty()
    {
        _storage.FailReads = true;

        await Assert.ThrowsAsync<InvalidOperationException>(() => Adapter().ScanAsync(default));
    }

    [Theory]
    [InlineData("[\"theirs\"]")]
    [InlineData(null)]
    public async Task A_word_added_while_a_remote_value_is_applied_is_kept(string? remote)
    {
        _storage.Values["Proofing.PersonalWords"] = "[\"old\"]";
        _storage.AfterRead = () => _storage.Values["Proofing.PersonalWords"] = "[\"old\",\"mine\"]";

        var result = await Adapter().ApplyAsync("Proofing.PersonalWords", remote, "[\"old\"]", default);

        Assert.Equal(SyncApplyStatus.Stale, result.Status);
        Assert.Equal("[\"old\",\"mine\"]", _storage.Values["Proofing.PersonalWords"]);
    }

    [Fact]
    public async Task Applying_a_value_writes_it_and_refreshes_the_settings_cache()
    {
        var result = await Adapter().ApplyAsync("Appearance.Theme", "\"light\"", null, default);

        Assert.Equal(SyncApplyStatus.Applied, result.Status);
        Assert.Equal("\"light\"", result.StoredBody);
        Assert.Equal("\"light\"", _storage.Values["Appearance.Theme"]);
        Assert.Equal(new[] { "Appearance.Theme" }, _cache.Invalidated);
    }

    [Fact]
    public async Task A_value_changed_since_the_scan_is_not_overwritten()
    {
        _storage.Values["Appearance.Theme"] = "\"dark\"";

        var result = await Adapter().ApplyAsync("Appearance.Theme", "\"light\"", "\"auto\"", default);

        Assert.Equal(SyncApplyStatus.Stale, result.Status);
        Assert.Equal("\"dark\"", _storage.Values["Appearance.Theme"]);
    }

    [Fact]
    public async Task Applying_a_delete_removes_the_stored_value()
    {
        _storage.Values["Appearance.Theme"] = "\"dark\"";

        var result = await Adapter().ApplyAsync("Appearance.Theme", null, "\"dark\"", default);

        Assert.Null(result.StoredBody);
        Assert.False(_storage.Values.ContainsKey("Appearance.Theme"));
    }

    [Fact]
    public async Task A_key_this_build_does_not_sync_is_accepted_and_not_written()
    {
        var result = await Adapter().ApplyAsync("AI.OpenRouter.ApiKey", "\"secret\"", null, default);

        Assert.Equal(SyncApplyStatus.Applied, result.Status);
        Assert.Empty(_storage.Values);
        Assert.Empty(_cache.Invalidated);
    }

    [Fact]
    public async Task Values_round_trip_through_the_real_storage_provider()
    {
        var path = Path.Combine(Path.GetTempPath(), "mnemo_sync_settings_" + Guid.NewGuid().ToString("N") + ".db");
        try
        {
            var storage = new Mnemo.Infrastructure.Services.SqliteStorageProvider(new TestLogger(), path);
            var adapter = new SettingsSyncAdapter(storage, _cache);
            await storage.SaveAsync("Appearance.Theme", "dark");
            await storage.SaveAsync("Proofing.PersonalWords", new[] { "alpha", "beta" });
            await storage.SaveAsync("Editor.Width", 720);

            var scanned = (await adapter.ScanAsync(default)).ToDictionary(e => e.Id, e => e.Body);

            Assert.Equal("\"dark\"", scanned["Appearance.Theme"]);
            Assert.Equal("[\"alpha\",\"beta\"]", scanned["Proofing.PersonalWords"]);
            Assert.Equal("720", scanned["Editor.Width"]);
            var applied = await adapter.ApplyAsync("Appearance.Theme", "\"light\"", scanned["Appearance.Theme"], default);
            Assert.Equal("\"light\"", applied.StoredBody);
            var typed = await storage.LoadAsync<string>("Appearance.Theme");
            Assert.Equal("light", typed.Value);
        }
        finally
        {
            SqliteTestPools.ClearPoolFor(path);
            File.Delete(path);
        }
    }

    private static string MergeOf(string? baseBody, string local, string localHlc, string remote, string remoteHlc) =>
        new SettingsSyncAdapter(new MemoryStorage(), new RecordingCache()).Merge(new SyncMergeInput("k", baseBody, local, localHlc, remote, remoteHlc));

    [Fact]
    public void Plain_values_take_the_newer_side()
    {
        Assert.Equal("\"b\"", MergeOf("\"x\"", "\"a\"", Hlc.Format(1, 0, "a"), "\"b\"", Hlc.Format(2, 0, "b")));
    }

    [Fact]
    public void Objects_merge_field_by_field()
    {
        var merged = MergeOf("{\"a\":1,\"b\":1}", "{\"a\":2,\"b\":1}", Hlc.Format(1, 0, "a"), "{\"a\":1,\"b\":3}", Hlc.Format(2, 0, "b"));

        Assert.Equal("{\"a\":2,\"b\":3}", merged);
    }

    [Fact]
    public void Lists_keep_additions_from_both_sides_and_honour_removals()
    {
        var merged = MergeOf("[\"x\",\"y\"]", "[\"x\",\"y\",\"mine\"]", Hlc.Format(1, 0, "a"), "[\"x\",\"theirs\"]", Hlc.Format(2, 0, "b"));

        Assert.Equal("[\"x\",\"theirs\",\"mine\"]", merged);
    }

    [Fact]
    public void List_merge_gives_the_same_result_with_the_sides_swapped()
    {
        var one = MergeOf(null, "[\"a\",\"b\"]", Hlc.Format(1, 0, "a"), "[\"b\",\"c\"]", Hlc.Format(2, 0, "b"));
        var two = MergeOf(null, "[\"b\",\"c\"]", Hlc.Format(2, 0, "b"), "[\"a\",\"b\"]", Hlc.Format(1, 0, "a"));

        Assert.Equal(one, two);
    }
}
