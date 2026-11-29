using System;

namespace Mnemo.Infrastructure.Tests.Flashcards;

internal sealed class TestTimeProvider : TimeProvider
{
    private readonly TimeZoneInfo _zone;

    public TestTimeProvider(DateTimeOffset now, TimeZoneInfo? zone = null)
    {
        UtcNow = now;
        _zone = zone ?? TimeZoneInfo.Utc;
    }

    public DateTimeOffset UtcNow { get; set; }

    public override DateTimeOffset GetUtcNow() => UtcNow;

    public override TimeZoneInfo LocalTimeZone => _zone;

    public void Advance(TimeSpan by) => UtcNow = UtcNow.Add(by);

    public void AdvanceTo(DateTimeOffset instant) => UtcNow = instant;
}
