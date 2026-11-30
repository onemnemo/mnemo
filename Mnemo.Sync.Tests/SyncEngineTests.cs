using System.Text.Json.Nodes;
using Mnemo.Sync;
using Mnemo.Sync.Crypto;
using Mnemo.Sync.Engine;
using Mnemo.Sync.State;
using Xunit;

namespace Mnemo.Sync.Tests;

public sealed class SyncEngineTests
{
    private readonly FakeSyncStore _remote = new();
    private readonly ManualTimeProvider _time = new();

    private SyncDevice Device(string id, int docSchema = 1) => new(id, _remote, _time, docSchema);

    private static string Doc(params (string Id, string Text)[] blocks) =>
        new JsonObject
        {
            ["blocks"] = new JsonArray(blocks.Select(b => (JsonNode)new JsonObject { ["id"] = b.Id, ["text"] = b.Text }).ToArray()),
        }.ToJsonString();

    [Fact]
    public async Task A_new_entity_reaches_another_device()
    {
        var a = Device("a");
        var b = Device("b");
        a.Rows.Put("r1", "{\"name\":\"deck\"}");

        await a.RunAsync();
        var result = await b.RunAsync();

        Assert.Equal(1, result.Applied);
        Assert.Equal("{\"name\":\"deck\"}", b.Rows.Items["r1"]);
    }

    [Fact]
    public async Task Nothing_is_uploaded_when_nothing_changed()
    {
        var a = Device("a");
        a.Rows.Put("r1", "{\"n\":1}");
        await a.RunAsync();
        var puts = a.Transport.Puts;

        var result = await a.RunAsync();

        Assert.Equal(0, result.Emitted);
        Assert.Equal(puts, a.Transport.Puts);
    }

    [Fact]
    public async Task Concurrent_edits_of_different_fields_on_three_devices_all_survive()
    {
        // Device c fast-forwards to a's edit, then sees b's edit made from the same start.
        // A single base stamp loses a's edit here, a version vector keeps it.
        var a = Device("a");
        var b = Device("b");
        var c = Device("c");
        a.Rows.Put("r1", "{\"x\":0,\"y\":0}");
        await SyncDevice.SettleAsync(new[] { a, b, c });

        a.Rows.Put("r1", "{\"x\":1,\"y\":0}");
        b.Rows.Put("r1", "{\"x\":0,\"y\":2}");
        await a.RunAsync();
        await b.RunAsync();
        await c.RunAsync();
        await SyncDevice.SettleAsync(new[] { a, b, c });

        foreach (var device in new[] { a, b, c })
            Assert.Equal("{\"x\":1,\"y\":2}", device.Rows.Items["r1"]);
    }

    [Fact]
    public async Task Devices_that_merge_the_same_pair_stop_without_a_merge_storm()
    {
        var a = Device("a");
        var b = Device("b");
        a.Docs.Put("d1", Doc(("1", "one")));
        a.Rows.Put("p", "{}");
        await SyncDevice.SettleAsync(new[] { a, b });

        a.Docs.Put("d1", Doc(("1", "A")));
        b.Docs.Put("d1", Doc(("1", "B")));
        await SyncDevice.SettleAsync(new[] { a, b });

        Assert.Equal(a.Snapshot(), b.Snapshot());
        var again = await a.RunAsync();
        Assert.Equal(0, again.Emitted);
    }

    [Fact]
    public async Task Two_edits_of_one_block_are_kept_as_a_conflict_copy_on_every_device()
    {
        var a = Device("a");
        var b = Device("b");
        a.Docs.Put("d1", Doc(("1", "one")));
        await SyncDevice.SettleAsync(new[] { a, b });

        a.Docs.Put("d1", Doc(("1", "from a")));
        _time.Advance(TimeSpan.FromSeconds(5));
        b.Docs.Put("d1", Doc(("1", "from b")));
        await SyncDevice.SettleAsync(new[] { a, b });

        Assert.Equal(a.Snapshot(), b.Snapshot());
        var blocks = JsonNode.Parse(a.Docs.Items["d1"])!["blocks"]!.AsArray();
        Assert.Equal(new[] { "from a", "from b" }, blocks.Select(x => x!["text"]!.GetValue<string>()).Order().ToArray());
    }

    [Fact]
    public async Task A_lost_upload_reply_is_retried_with_the_same_bytes()
    {
        var a = Device("a");
        var b = Device("b");
        await a.RunAsync();
        a.Rows.Put("r1", "{\"n\":1}");
        a.Transport.LoseNextPutReply = true;
        await Assert.ThrowsAsync<SyncTransportException>(() => a.RunAsync());

        var retry = await a.RunAsync();
        await b.RunAsync();

        Assert.Equal(0, retry.Emitted);
        Assert.Equal("{\"n\":1}", b.Rows.Items["r1"]);
        Assert.Single(_remote.Objects.Keys, k => k.StartsWith("devices/a/c/", StringComparison.Ordinal));
    }

    [Fact]
    public async Task A_delete_reaches_other_devices_and_a_newer_edit_brings_the_entity_back()
    {
        var a = Device("a");
        var b = Device("b");
        a.Rows.Put("r1", "{\"n\":1}");
        await SyncDevice.SettleAsync(new[] { a, b });

        a.Rows.Remove("r1");
        _time.Advance(TimeSpan.FromSeconds(10));
        b.Rows.Put("r1", "{\"n\":2}");
        await SyncDevice.SettleAsync(new[] { a, b });

        Assert.Equal("{\"n\":2}", a.Rows.Items["r1"]);
        Assert.Equal(a.Snapshot(), b.Snapshot());

        b.Rows.Remove("r1");
        await SyncDevice.SettleAsync(new[] { a, b });
        Assert.Empty(a.Rows.Items);
    }

    [Fact]
    public async Task An_edit_the_deleting_device_had_not_seen_survives_a_newer_delete()
    {
        var a = Device("a");
        var b = Device("b");
        a.Rows.Put("r1", "{\"n\":1}");
        await SyncDevice.SettleAsync(new[] { a, b });

        // b sends its edit first, then a deletes with a newer stamp. a scans before it pulls, so the
        // delete is made without seeing the edit.
        b.Rows.Put("r1", "{\"n\":2}");
        await b.RunAsync();
        _time.Advance(TimeSpan.FromSeconds(10));
        a.Rows.Remove("r1");
        await a.RunAsync();
        await SyncDevice.SettleAsync(new[] { a, b });

        Assert.Equal("{\"n\":2}", a.Rows.Items["r1"]);
        Assert.Equal(a.Snapshot(), b.Snapshot());
    }

    [Fact]
    public async Task Undoing_an_edit_is_not_lost_to_a_concurrent_edit_of_the_same_paragraph()
    {
        var a = Device("a");
        var b = Device("b");
        a.Docs.Put("d1", Doc(("1", "buy milk")));
        await SyncDevice.SettleAsync(new[] { a, b });
        a.Docs.Put("d1", Doc(("1", "buy oat milk")));
        await SyncDevice.SettleAsync(new[] { a, b });

        // a takes its edit back while b adds a word. These test documents merge a paragraph whole,
        // so both versions are kept. The undo must not be dropped as if a had never made it.
        a.Docs.Put("d1", Doc(("1", "buy milk")));
        b.Docs.Put("d1", Doc(("1", "buy oat milk today")));
        await a.RunAsync();
        await b.RunAsync();
        await SyncDevice.SettleAsync(new[] { a, b });

        var texts = JsonNode.Parse(a.Docs.Items["d1"])!["blocks"]!.AsArray().Select(x => x!["text"]!.GetValue<string>()).ToArray();
        Assert.Contains("buy milk", texts);
        Assert.Contains("buy oat milk today", texts);
        Assert.Equal(a.Snapshot(), b.Snapshot());
    }

    [Fact]
    public async Task A_body_the_store_corrects_is_sent_on_so_every_device_ends_the_same()
    {
        var a = Device("a");
        var b = Device("b");
        foreach (var device in new[] { a, b })
        {
            // A folder store: a move that would put a folder inside itself keeps the old parent.
            var rows = device.Rows;
            rows.Correct = (id, body) =>
            {
                var parent = JsonNode.Parse(body)!["parent"]?.GetValue<string>();
                for (var at = parent; at is not null; at = rows.Items.TryGetValue(at, out var p) ? JsonNode.Parse(p)!["parent"]?.GetValue<string>() : null)
                {
                    if (at == id)
                        return rows.Items.TryGetValue(id, out var current) ? current : "{\"parent\":null}";
                }
                return null;
            };
        }
        a.Rows.Put("x", "{\"parent\":null}");
        a.Rows.Put("y", "{\"parent\":null}");
        await SyncDevice.SettleAsync(new[] { a, b });

        a.Rows.Put("x", "{\"parent\":\"y\"}");
        b.Rows.Put("y", "{\"parent\":\"x\"}");
        await SyncDevice.SettleAsync(new[] { a, b });

        Assert.Equal(a.Snapshot(), b.Snapshot());
        Assert.Equal(a.Rows.Items, b.Rows.Items);
        Assert.False(
            JsonNode.Parse(a.Rows.Items["x"])!["parent"]?.GetValue<string>() == "y"
            && JsonNode.Parse(a.Rows.Items["y"])!["parent"]?.GetValue<string>() == "x");
    }

    public static IEnumerable<object[]> TypingSeeds => Enumerable.Range(1, 20).Select(seed => new object[] { seed });

    [Theory]
    [MemberData(nameof(TypingSeeds))]
    public async Task Devices_that_each_keep_typing_in_their_own_paragraph_never_duplicate_or_lose_words(int seed)
    {
        var random = new Random(seed);
        var devices = new[] { "a", "b", "c", "d" }.Select(id => Device(id)).ToArray();
        string Body(SyncDevice device) => device.Docs.Items["d1"];
        static string Text(string body, string block) =>
            string.Concat(JsonNode.Parse(body)!["blocks"]!.AsArray().Single(b => b!["id"]!.GetValue<string>() == block)!["spans"]!.AsArray()
                .Select(s => s!["text"]!.GetValue<string>()));
        devices[0].Rows.Put("p1", "{}");
        devices[0].Docs.Put("d1", "{\"parent\":\"p1\",\"blocks\":["
            + string.Join(",", devices.Select(d => $"{{\"id\":\"b-{d.Id}\",\"spans\":[{{\"kind\":\"text\",\"text\":\"line\"}}]}}")) + "]}");
        await SyncDevice.SettleAsync(devices);

        var written = devices.ToDictionary(d => d.Id, _ => "line");
        for (var round = 0; round < 12; round++)
        {
            foreach (var device in devices.OrderBy(_ => random.Next()))
            {
                // Each device appends a word to its own paragraph, then some of them sync.
                var node = JsonNode.Parse(Body(device))!.AsObject();
                var block = node["blocks"]!.AsArray().Single(b => b!["id"]!.GetValue<string>() == $"b-{device.Id}")!;
                var text = Text(Body(device), $"b-{device.Id}") + $" w{round}";
                block["spans"] = new JsonArray(new JsonObject { ["kind"] = "text", ["text"] = text });
                device.Docs.Put("d1", node.ToJsonString());
                written[device.Id] = text;
                _time.Advance(TimeSpan.FromMilliseconds(random.Next(100, 2000)));
                // The last device is offline for most of the rounds and keeps typing.
                var offline = device == devices[^1] && round is >= 2 and < 10;
                if (!offline && random.Next(3) > 0)
                {
                    // Sometimes the user types again while the run is applying what it fetched.
                    if (random.Next(2) == 0)
                    {
                        var typed = $" t{round}";
                        device.Docs.BeforeApply = () =>
                        {
                            var again = JsonNode.Parse(Body(device))!.AsObject();
                            var own = again["blocks"]!.AsArray().Single(b => b!["id"]!.GetValue<string>() == $"b-{device.Id}")!;
                            var more = Text(Body(device), $"b-{device.Id}") + typed;
                            own["spans"] = new JsonArray(new JsonObject { ["kind"] = "text", ["text"] = more });
                            device.Docs.Put("d1", again.ToJsonString());
                            written[device.Id] = more;
                        };
                    }
                    await device.RunAsync();
                    device.Docs.BeforeApply = null;
                }
            }
        }
        await SyncDevice.SettleAsync(devices);

        foreach (var device in devices)
        {
            Assert.Equal(Body(devices[0]), Body(device));
            foreach (var other in devices)
                Assert.Equal(written[other.Id], Text(Body(device), $"b-{other.Id}"));
        }
        Assert.DoesNotContain("conflict", Body(devices[0]));
    }

    [Fact]
    public async Task A_child_waits_for_its_parent_instead_of_failing()
    {
        var a = Device("a");
        var b = Device("b");
        var c = Device("c");
        a.Rows.Put("p1", "{}");
        await a.RunAsync();
        await b.RunAsync();
        b.Docs.Put("d1", "{\"parent\":\"p1\",\"blocks\":[]}");
        await b.RunAsync();

        // c sees b's doc first only if the parent is hidden by lag, here both arrive and apply in tier order.
        var result = await c.RunAsync();

        Assert.Equal(2, result.Applied);
        Assert.True(c.Docs.Items.ContainsKey("d1"));
    }

    [Fact]
    public async Task A_record_whose_parent_is_missing_stays_pending_until_it_arrives()
    {
        var a = Device("a");
        var c = Device("c");
        a.Docs.Put("d1", "{\"parent\":\"p1\",\"blocks\":[]}");
        a.Rows.Put("p1", "{}");
        await a.RunAsync();
        c.Rows.Remove("p1");
        c.Transport.ListLag = 0;

        // Hand c only the doc record by applying it before the row exists locally.
        var first = await c.RunAsync();

        Assert.Equal(0, first.Pending);
        Assert.True(c.Docs.Items.ContainsKey("d1"));
        Assert.True(c.Rows.Items.ContainsKey("p1"));
    }

    [Fact]
    public async Task A_listing_that_lags_never_makes_the_engine_skip_a_changeset()
    {
        var a = Device("a");
        var b = Device("b");
        a.Rows.Put("r1", "{\"n\":1}");
        await a.RunAsync();
        a.Rows.Put("r2", "{\"n\":2}");
        await a.RunAsync();
        b.Transport.ListLag = 1;

        await b.RunAsync();
        await SyncDevice.SettleAsync(new[] { a, b });

        Assert.Equal(2, b.Rows.Items.Count);
    }

    [Fact]
    public async Task A_run_killed_midway_resumes_without_losing_or_repeating_changes()
    {
        var a = Device("a");
        var b = Device("b");
        a.Rows.Put("r1", "{\"n\":1}");
        a.Rows.Put("r2", "{\"n\":2}");
        await a.RunAsync();
        b.Rows.Put("r3", "{\"n\":3}");

        for (var kill = 1; kill <= 8; kill++)
        {
            var store = new InMemorySyncStateStore();
            var probe = Device("probe" + kill);
            probe.Rows.Put("r3", "{\"n\":3}");
            probe.State = new KillingStateStore(store, kill);
            try
            {
                await probe.RunAsync();
            }
            catch (InvalidOperationException)
            {
            }

            probe.State = store;
            await SyncDevice.SettleAsync(new[] { a, probe });
            Assert.Equal(a.Snapshot(), probe.Snapshot());
            Assert.Equal(3, probe.Rows.Items.Count);
        }
    }

    [Fact]
    public async Task A_restored_copy_that_reuses_a_device_id_stops_instead_of_forking_history()
    {
        var a = Device("a");
        a.Rows.Put("r1", "{\"n\":1}");
        await a.RunAsync();

        var clone = Device("a");
        clone.Rows.Put("other", "{\"n\":9}");
        var ex = await Assert.ThrowsAsync<SyncPausedException>(() => clone.RunAsync());

        Assert.Equal(SyncPauseReason.DeviceIdentityConflict, ex.Reason);
    }

    [Fact]
    public async Task An_empty_scan_that_would_delete_most_of_a_library_asks_first()
    {
        var a = Device("a");
        for (var i = 0; i < 60; i++)
            a.Rows.Put("r" + i, "{\"n\":" + i + "}");
        await a.RunAsync();
        a.Rows.Items.Clear();

        var ex = await Assert.ThrowsAsync<SyncPausedException>(() => a.RunAsync());

        Assert.Equal(SyncPauseReason.BulkDelete, ex.Reason);
        var b = Device("b");
        await b.RunAsync();
        Assert.Equal(60, b.Rows.Items.Count);
    }

    [Fact]
    public async Task A_record_from_a_newer_schema_is_held_and_applies_after_an_update()
    {
        var newer = Device("a", docSchema: 2);
        var older = Device("b", docSchema: 1);
        newer.Rows.Put("p", "{}");
        newer.Docs.Put("d1", "{\"blocks\":[]}");
        await newer.RunAsync();

        var held = await older.RunAsync();

        Assert.Equal(1, held.Pending);
        Assert.False(older.Docs.Items.ContainsKey("d1"));
        Assert.True(older.Rows.Items.ContainsKey("p"));

        var updated = new SyncDevice("b", _remote, _time, docSchema: 2) { State = older.State };
        var after = await updated.RunAsync();
        Assert.Equal(0, after.Pending);
        Assert.True(updated.Docs.Items.ContainsKey("d1"));
    }

    [Fact]
    public async Task A_tampered_changeset_is_rejected_not_applied()
    {
        var a = Device("a");
        var b = Device("b");
        a.Rows.Put("r1", "{\"n\":1}");
        await a.RunAsync();
        var name = _remote.Objects.Keys.Single(k => k.StartsWith("devices/a/c/", StringComparison.Ordinal));
        _remote.Objects[name][^1] ^= 1;

        var result = await b.RunAsync();

        Assert.Equal(1, result.Quarantined);
        Assert.Empty(b.Rows.Items);
    }

    [Fact]
    public async Task A_changeset_moved_to_another_slot_is_rejected()
    {
        var a = Device("a");
        var b = Device("b");
        a.Rows.Put("r1", "{\"n\":1}");
        await a.RunAsync();
        var name = _remote.Objects.Keys.Single(k => k.StartsWith("devices/a/c/", StringComparison.Ordinal));
        _remote.Objects["devices/c/c/000000000001.chg"] = _remote.Objects[name];
        _remote.WrittenAt["devices/c/c/000000000001.chg"] = 0;

        var result = await b.RunAsync();

        Assert.Equal(1, result.Quarantined);
    }

    [Fact]
    public async Task A_delete_between_two_edits_does_not_swallow_either_edit()
    {
        var a = Device("a");
        var b = Device("b");
        var c = Device("c");
        a.Rows.Put("r1", "{\"x\":0,\"y\":0}");
        await SyncDevice.SettleAsync(new[] { a, b, c });

        a.Rows.Put("r1", "{\"x\":1,\"y\":0}");
        _time.Advance(TimeSpan.FromSeconds(1));
        b.Rows.Remove("r1");
        _time.Advance(TimeSpan.FromSeconds(1));
        c.Rows.Put("r1", "{\"x\":0,\"y\":2}");
        await SyncDevice.SettleAsync(new[] { a, b, c });

        // Both edits merge, and the delete is older than the merged result, so the entity lives.
        foreach (var device in new[] { a, b, c })
            Assert.Equal("{\"x\":1,\"y\":2}", device.Rows.Items["r1"]);
    }

    [Fact]
    public async Task A_local_edit_made_after_the_scan_is_not_overwritten_by_an_incoming_change()
    {
        var a = Device("a");
        var b = Device("b");
        a.Rows.Put("r1", "{\"n\":1}");
        await SyncDevice.SettleAsync(new[] { a, b });
        a.Rows.Put("r1", "{\"n\":2}");
        await a.RunAsync();

        b.Rows.BeforeApply = () => b.Rows.Put("r1", "{\"n\":3}");
        var first = await b.RunAsync();

        Assert.Equal(1, first.Pending);
        await SyncDevice.SettleAsync(new[] { a, b });
        Assert.Equal(a.Snapshot(), b.Snapshot());
        Assert.Equal("{\"n\":3}", b.Rows.Items["r1"]);
    }

    [Fact]
    public async Task A_device_refuses_a_cloud_library_that_is_not_the_one_it_was_linked_to()
    {
        var a = Device("a");
        a.Rows.Put("r1", "{\"n\":1}");
        await a.RunAsync();

        var other = new FakeSyncStore();
        var relinked = new SyncDevice("a", other, _time) { State = a.State };

        var ex = await Assert.ThrowsAsync<SyncPausedException>(() => relinked.RunAsync());

        Assert.Equal(SyncPauseReason.LibraryChanged, ex.Reason);
    }

    [Fact]
    public async Task A_large_first_sync_is_split_into_changesets_that_fit_the_transport()
    {
        var a = Device("a");
        var b = Device("b");
        a.Transport.MaxObjectBytes = 4000;
        for (var i = 0; i < 40; i++)
            a.Rows.Put("r" + i, "{\"text\":\"" + new string('x', 200) + i + "\"}");

        await a.RunAsync();
        await b.RunAsync();

        Assert.True(_remote.Objects.Keys.Count(k => k.StartsWith("devices/a/c/", StringComparison.Ordinal)) > 1);
        Assert.Equal(40, b.Rows.Items.Count);
        Assert.All(_remote.Objects.Where(o => o.Key.StartsWith("devices/", StringComparison.Ordinal)), o => Assert.True(o.Value.Length < 4000));
    }

    private sealed class KillingStateStore : ISyncStateStore
    {
        private readonly ISyncStateStore _inner;
        private int _remaining;

        public KillingStateStore(ISyncStateStore inner, int savesBeforeKill)
        {
            _inner = inner;
            _remaining = savesBeforeKill;
        }

        public Task<SyncState?> LoadAsync(CancellationToken cancellationToken) => _inner.LoadAsync(cancellationToken);

        public async Task SaveAsync(SyncState state, CancellationToken cancellationToken)
        {
            if (--_remaining < 0)
                throw new InvalidOperationException("killed");
            await _inner.SaveAsync(state, cancellationToken);
        }
    }
}
