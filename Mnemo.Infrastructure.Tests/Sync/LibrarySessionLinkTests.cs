using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Crypto;

namespace Mnemo.Infrastructure.Tests.Sync;

public sealed class LibrarySessionLinkTests
{
    private const int Weak = 1000;

    [Fact]
    public async Task Opening_an_empty_store_never_creates_a_library()
    {
        var store = new FakeSyncStore();

        await Assert.ThrowsAsync<NoLibraryException>(() =>
            LibrarySession.OpenExistingAsync(new FakeSyncTransport(store), "pw", 0, default, Weak));
        await Assert.ThrowsAsync<LibraryMissingException>(() =>
            LibrarySession.OpenExistingAsync(new FakeSyncTransport(store), "pw", 2, default, Weak));
        Assert.Empty(store.Objects);
    }

    [Fact]
    public async Task Opening_finds_a_header_that_the_listing_does_not_show_yet()
    {
        var store = new FakeSyncStore();
        var created = await LibrarySession.CreateNewAsync(new FakeSyncTransport(store), "pw", SyncDevice.FastKdf, default);
        var lagging = new FakeSyncTransport(store) { HideFromListings = n => n.StartsWith("library/", StringComparison.Ordinal) };

        var opened = await LibrarySession.OpenExistingAsync(lagging, "pw", 0, default, Weak);

        Assert.Equal(created.LibraryId, opened.LibraryId);
    }

    [Fact]
    public async Task Creating_refuses_a_store_that_holds_a_library_even_one_hidden_from_the_listing()
    {
        var store = new FakeSyncStore();
        await LibrarySession.CreateNewAsync(new FakeSyncTransport(store), "pw", SyncDevice.FastKdf, default);
        var lagging = new FakeSyncTransport(store) { HideFromListings = n => n.StartsWith("library/", StringComparison.Ordinal) };

        await Assert.ThrowsAsync<LibraryExistsException>(() =>
            LibrarySession.CreateNewAsync(new FakeSyncTransport(store), "other", SyncDevice.FastKdf, default));
        await Assert.ThrowsAsync<LibraryExistsException>(() =>
            LibrarySession.CreateNewAsync(lagging, "other", SyncDevice.FastKdf, default));
        Assert.Single(store.Objects);
    }

    [Fact]
    public async Task Creating_refuses_when_another_device_writes_the_header_between_the_check_and_the_write()
    {
        var store = new FakeSyncStore();
        var racing = new RacingTransport(new FakeSyncTransport(store), () =>
            LibrarySession.CreateNewAsync(new FakeSyncTransport(store), "theirs", SyncDevice.FastKdf, default));

        await Assert.ThrowsAsync<LibraryExistsException>(() =>
            LibrarySession.CreateNewAsync(racing, "mine", SyncDevice.FastKdf, default));
        await LibrarySession.OpenExistingAsync(new FakeSyncTransport(store), "theirs", 0, default, Weak);
    }

    [Fact]
    public async Task A_saved_ring_opens_the_library_without_the_passphrase_and_never_contains_it()
    {
        var store = new FakeSyncStore();
        var created = await LibrarySession.CreateNewAsync(new FakeSyncTransport(store), "a long passphrase", SyncDevice.FastKdf, default);
        var ring = created.ExportRing();

        var resumed = await LibrarySession.ResumeAsync(new FakeSyncTransport(store), ring, 1, default);

        Assert.DoesNotContain("a long passphrase", ring, StringComparison.Ordinal);
        Assert.Equal(created.LibraryId, resumed.LibraryId);
        var sealedBytes = created.Sealer.Seal("hello"u8, "slot");
        Assert.Equal("hello"u8.ToArray(), resumed.Sealer.Open(sealedBytes, "slot"));
    }

    [Fact]
    public async Task A_saved_ring_refuses_another_library_a_missing_one_and_a_damaged_ring()
    {
        var store = new FakeSyncStore();
        var created = await LibrarySession.CreateNewAsync(new FakeSyncTransport(store), "pw", SyncDevice.FastKdf, default);
        var ring = created.ExportRing();

        await Assert.ThrowsAsync<PassphraseNeededException>(() =>
            LibrarySession.ResumeAsync(new FakeSyncTransport(store), "{not json", 0, default));

        store.Objects.Clear();
        await Assert.ThrowsAsync<LibraryMissingException>(() =>
            LibrarySession.ResumeAsync(new FakeSyncTransport(store), ring, 1, default));

        await LibrarySession.CreateNewAsync(new FakeSyncTransport(store), "pw", SyncDevice.FastKdf, default);
        await Assert.ThrowsAsync<LibraryChangedException>(() =>
            LibrarySession.ResumeAsync(new FakeSyncTransport(store), ring, 1, default));
    }

    /// <summary>Lets another writer in just before the first header is created.</summary>
    private sealed class RacingTransport : ISyncTransport
    {
        private readonly ISyncTransport _inner;
        private Func<Task>? _before;

        public RacingTransport(ISyncTransport inner, Func<Task> before)
        {
            _inner = inner;
            _before = before;
        }

        public TransportCapabilities Capabilities => _inner.Capabilities;

        public Task<IReadOnlyList<SyncObjectInfo>> ListAsync(string prefix, string? afterName, CancellationToken cancellationToken) =>
            _inner.ListAsync(prefix, afterName, cancellationToken);

        public Task<byte[]> GetAsync(string name, CancellationToken cancellationToken) => _inner.GetAsync(name, cancellationToken);

        public async Task<bool> PutNewAsync(string name, ReadOnlyMemory<byte> data, CancellationToken cancellationToken)
        {
            if (_before is { } before)
            {
                _before = null;
                await before();
            }
            return await _inner.PutNewAsync(name, data, cancellationToken);
        }

        public Task DeleteAsync(string name, CancellationToken cancellationToken) => _inner.DeleteAsync(name, cancellationToken);
    }
}
