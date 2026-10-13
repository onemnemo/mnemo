using System.Text.Json;
using Mnemo.Host.Events;

namespace Mnemo.Host.Tests.Events;

/// <summary>Collects what a bridge publishes, as the SSE endpoint would see it.</summary>
internal sealed class ChangeEventProbe : IAsyncDisposable
{
    private static readonly TimeSpan Wait = TimeSpan.FromSeconds(5);
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private readonly IEventSubscription _subscription;

    public ChangeEventProbe(AppEventHub hub) => _subscription = hub.Subscribe();

    /// <summary>The next event as its type and JSON payload. Fails the test when none arrives.</summary>
    public async Task<(string Type, JsonElement Data)> NextAsync()
    {
        using var cts = new CancellationTokenSource(Wait);
        try
        {
            var evt = await _subscription.Reader.ReadAsync(cts.Token).ConfigureAwait(false);
            return (evt.Type, JsonSerializer.SerializeToElement(evt.Data, Json));
        }
        catch (OperationCanceledException)
        {
            Assert.Fail($"No event arrived inside {Wait}.");
            throw;
        }
    }

    /// <summary>True when nothing is published inside the given time.</summary>
    public async Task<bool> StaysQuietAsync(TimeSpan quiet)
    {
        using var cts = new CancellationTokenSource(quiet);
        try
        {
            await _subscription.Reader.ReadAsync(cts.Token).ConfigureAwait(false);
            return false;
        }
        catch (OperationCanceledException)
        {
            return true;
        }
    }

    public ValueTask DisposeAsync() => _subscription.DisposeAsync();
}
