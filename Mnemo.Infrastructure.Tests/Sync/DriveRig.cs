using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Transports.GoogleDrive;

namespace Mnemo.Infrastructure.Tests.Sync;

/// <summary>One Drive transport over a stand-in Drive, with a clock and a delay the test controls.</summary>
internal sealed class DriveRig
{
    public DriveRig(FakeDriveHandler? handler = null, ISyncCacheStore? cache = null, ManualTimeProvider? time = null, int? chunkBytes = null)
    {
        Handler = handler ?? new FakeDriveHandler();
        Time = time ?? new ManualTimeProvider();
        Tokens = new FakeTokenSource();
        Transport = new GoogleDriveTransport(
            new HttpClient(Handler) { BaseAddress = new Uri("https://www.googleapis.com") },
            Tokens,
            Time,
            (wait, _) =>
            {
                Delays.Add(wait);
                Time.Advance(wait);
                OnDelay?.Invoke();
                return Task.CompletedTask;
            },
            cache)
        {
            UploadChunkBytes = chunkBytes ?? 8 * 1024 * 1024,
        };
    }

    public FakeDriveHandler Handler { get; }

    public ManualTimeProvider Time { get; }

    public FakeTokenSource Tokens { get; }

    public List<TimeSpan> Delays { get; } = new();

    /// <summary>Runs on every wait, to let time heal what the stand-in Drive was holding back.</summary>
    public Action? OnDelay { get; set; }

    public GoogleDriveTransport Transport { get; }

    public static byte[] Bytes(string text) => System.Text.Encoding.UTF8.GetBytes(text);
}
