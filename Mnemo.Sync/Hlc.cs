using System.Globalization;

namespace Mnemo.Sync;

/// <summary>
/// Hybrid logical clock stamps as text of fixed width. They hold the wall time in milliseconds, a counter and the
/// device id, in that order. Comparing two as ordinal strings compares the clocks.
/// </summary>
public static class Hlc
{
    public static string Format(long wallMs, int counter, string deviceId) =>
        string.Create(CultureInfo.InvariantCulture, $"{wallMs:D15}-{counter:D6}-{deviceId}");

    public static int Compare(string a, string b) => string.CompareOrdinal(a, b);

    /// <summary>Reads the wall time out of a stamp. A malformed stamp reads as zero.</summary>
    public static long WallMs(string stamp) =>
        stamp.Length > 15 && long.TryParse(stamp.AsSpan(0, 15), NumberStyles.None, CultureInfo.InvariantCulture, out var wall)
            ? wall
            : 0;
}

/// <summary>
/// Stamps this device's own edits. The stamp only orders last-writer-wins ties between concurrent
/// versions. It never rewrites a stamp received from another device.
/// </summary>
public sealed class HlcClock
{
    /// <summary>How far ahead of this device's clock an observed remote stamp may pull the clock.</summary>
    public static readonly TimeSpan MaxForwardSkew = TimeSpan.FromMinutes(10);

    private readonly TimeProvider _time;
    private readonly string _deviceId;
    private long _wall;
    private int _counter;

    public HlcClock(TimeProvider time, string deviceId, long wallMs = 0, int counter = 0)
    {
        _time = time;
        _deviceId = deviceId;
        _wall = wallMs;
        _counter = counter;
    }

    public long WallMs => _wall;

    public int Counter => _counter;

    public string Next()
    {
        var now = _time.GetUtcNow().ToUnixTimeMilliseconds();
        if (now > _wall)
        {
            _wall = now;
            _counter = 0;
        }
        else
        {
            _counter++;
        }
        return Hlc.Format(_wall, _counter, _deviceId);
    }

    /// <summary>
    /// Moves the clock past a remote stamp so the next local stamp sorts after it. It never moves further than <see
    /// cref="MaxForwardSkew"/> ahead of the clock of this device. Otherwise one device with a wrong clock would make
    /// later edits on all others lose.
    /// </summary>
    public void Observe(string remoteStamp)
    {
        var ceiling = _time.GetUtcNow().Add(MaxForwardSkew).ToUnixTimeMilliseconds();
        var remote = Math.Min(Hlc.WallMs(remoteStamp), ceiling);
        if (remote > _wall)
        {
            _wall = remote;
            _counter = 0;
        }
    }
}
