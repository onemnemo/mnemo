namespace Mnemo.Host.Events;

public interface IAppEventPublisher
{
    /// <summary>
    /// A full buffer evicts its oldest event and still counts. Acceptance does not confirm client delivery.
    /// </summary>
    int Publish(AppEvent evt);
}
