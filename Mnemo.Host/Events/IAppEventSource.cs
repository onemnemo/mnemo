using System.Threading.Channels;

namespace Mnemo.Host.Events;

public interface IAppEventSource
{
    IEventSubscription Subscribe();
}

/// <summary>A single client's event feed. Disposing detaches it from the hub.</summary>
public interface IEventSubscription : IAsyncDisposable
{
    ChannelReader<AppEvent> Reader { get; }
}
