using System.Reflection;
using Mnemo.Core.Models.Mindmap;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Sync;
using Mnemo.Host.Sync;
using Mnemo.Infrastructure.Services.Sync.Engine;
using Mnemo.Infrastructure.Tests.Sync;

namespace Mnemo.Host.Tests.Sync;

public sealed class SyncHintBridgeTests
{
    [Fact]
    public void A_synced_setting_is_hinted_by_key_and_any_other_setting_is_not()
    {
        var (settings, settingsEvents) = EventOnly<ISettingsService>.Create();
        var (maps, _) = EventOnly<IMindmapService>.Create();
        var hints = new SyncHints();
        using var bridge = new SyncHintBridge(settings, maps, hints);

        settingsEvents.Raise("SettingChanged", settings, "Window.Width");
        var nothing = hints.Take();
        settingsEvents.Raise("SettingChanged", settings, "Appearance.Theme");

        Assert.Empty(nothing);
        Assert.Equal(new[] { "Appearance.Theme" }, hints.Take()["setting"]!);
    }

    [Fact]
    public void A_mind_map_change_is_hinted_by_its_id_and_disposing_stops_the_hints()
    {
        var (settings, _) = EventOnly<ISettingsService>.Create();
        var (maps, mapEvents) = EventOnly<IMindmapService>.Create();
        var hints = new SyncHints();
        var bridge = new SyncHintBridge(settings, maps, hints);

        mapEvents.Raise("Changed", maps, new MindmapChangedEventArgs { MapId = "map-1" });
        var first = hints.Take();
        bridge.Dispose();
        mapEvents.Raise("Changed", maps, new MindmapChangedEventArgs { MapId = "map-2" });

        Assert.Equal(new[] { "map-1" }, first["mindmap"]!);
        Assert.Empty(hints.Take());
    }

    [Fact]
    public async Task A_run_that_applied_an_item_leaves_no_hint_for_it()
    {
        var remote = new FakeSyncStore();
        await using var a = new SyncRig(remote);
        await using var b = new SyncRig(remote);
        await a.CreateAsync();
        await b.JoinAsync();

        a.Rows.Put("r1", """{"v":1}""");
        a.Coordinator.SyncNow();
        await a.SettleAsync();
        b.Rows.BeforeApply = () => b.Hints.Changed("row", "r1");
        b.Time.Advance(SyncPlanner.RemoteInterval);
        await b.SettleAsync();

        Assert.True(b.Rows.Items.ContainsKey("r1"));
        Assert.False(b.Hints.Any);
    }

    /// <summary>An interface stand-in that only keeps event handlers, so a test can raise the events.</summary>
    public class EventOnly<T> : DispatchProxy
        where T : class
    {
        private readonly Dictionary<string, Delegate?> _handlers = new(StringComparer.Ordinal);

        public static (T Proxy, EventOnly<T> Events) Create()
        {
            var proxy = Create<T, EventOnly<T>>();
            return (proxy, (EventOnly<T>)(object)proxy);
        }

        public void Raise(string name, object sender, object args) =>
            _handlers.GetValueOrDefault(name)?.DynamicInvoke(sender, args);

        protected override object? Invoke(MethodInfo? method, object?[]? args)
        {
            if (method is null || args is null || args.Length != 1)
                throw new NotSupportedException(method?.Name);
            if (method.Name.StartsWith("add_", StringComparison.Ordinal))
                _handlers[method.Name[4..]] = Delegate.Combine(_handlers.GetValueOrDefault(method.Name[4..]), (Delegate?)args[0]);
            else if (method.Name.StartsWith("remove_", StringComparison.Ordinal))
                _handlers[method.Name[7..]] = Delegate.Remove(_handlers.GetValueOrDefault(method.Name[7..]), (Delegate?)args[0]);
            else
                throw new NotSupportedException(method.Name);
            return null;
        }
    }
}
