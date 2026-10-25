using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Services.Sync.Assets;
using Mnemo.Infrastructure.Services.Sync.Crypto;
using Mnemo.Infrastructure.Services.Sync.State;

namespace Mnemo.Infrastructure.Tests.Sync;

/// <summary>Devices with a real shared image store each, over one fake remote.</summary>
public sealed class BlobSyncTestKit : IDisposable
{
    private readonly Dictionary<string, SharedImageStore> _images = new(StringComparer.Ordinal);

    public FakeSyncStore Remote { get; } = new();

    public ManualTimeProvider Time { get; } = new();

    public string Root { get; } = Path.Combine(Path.GetTempPath(), "mnemo_sync_blobs_" + Guid.NewGuid().ToString("N"));

    public void Dispose()
    {
        if (Directory.Exists(Root))
            Directory.Delete(Root, recursive: true);
    }

    public SyncDevice Device(string id, ISyncStateStore? state = null)
    {
        var images = new SharedImageStore(new ImageFileLocks(), new TestLogger(), Path.Combine(Root, id));
        _images[id] = images;
        return new SyncDevice(id, Remote, Time, state: state)
        {
            Assets = new ImageSyncAssetStore(images),
            PendingAssets = new SyncPendingAssets(),
        };
    }

    public static byte[] Png(int length, int seed)
    {
        var bytes = new byte[length];
        new Random(seed).NextBytes(bytes);
        new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A }.CopyTo(bytes, 0);
        return bytes;
    }

    public async Task<(string Name, byte[] Bytes)> ImageAsync(string device, int length = 4096, int seed = 1)
    {
        var bytes = Png(length, seed);
        var name = await _images[device].SaveAsync(new MemoryStream(bytes));
        return (name, bytes);
    }

    public string PathOn(string device, string name) => Path.Combine(_images[device].Directory, name);

    public static string Body(params string[] images) => $"{{\"images\":\"{string.Join(' ', images)}\"}}";

    public List<string> BlobNames() => Remote.Objects.Keys.Where(k => k.StartsWith("blobs/", StringComparison.Ordinal)).ToList();

    public async Task<LibrarySession> LibraryAsync() =>
        await LibraryTestKit.OpenOrCreateAsync(new FakeSyncTransport(Remote), SyncDevice.Passphrase, 0, SyncDevice.FastKdf, default, minimumIterations: 1000);

    public async Task<string> BlobObjectNameAsync(string contentName) =>
        "blobs/" + (await LibraryAsync()).Sealer.BlobId(contentName);
}
