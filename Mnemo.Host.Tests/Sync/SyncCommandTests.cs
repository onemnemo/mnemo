using Mnemo.Core.Services.Sync;
using Mnemo.Host.Sync;
using Mnemo.Infrastructure.Services.Sync.State;
using Mnemo.Infrastructure.Services.Sync.Transports.GoogleDrive;
using Mnemo.Infrastructure.Tests.Sync;

namespace Mnemo.Host.Tests.Sync;

public sealed class SyncCommandTests
{
    [Fact]
    public async Task A_command_during_a_run_cancels_it_waits_for_it_and_the_run_keeps_its_outbox()
    {
        var remote = new FakeSyncStore();
        var transport = new HoldingTransport(new FakeSyncTransport(remote));
        await using var a = new SyncRig(remote, transport: transport);
        await using var b = new SyncRig(remote);
        await a.CreateAsync();
        await b.JoinAsync();

        a.Rows.Put("r1", """{"v":1}""");
        transport.HoldChanges = new TaskCompletionSource();
        a.Coordinator.SyncNow();
        await transport.Held.Task.WaitAsync(TimeSpan.FromSeconds(10));

        var off = await a.Coordinator.TurnOffAsync(signOut: false).WaitAsync(TimeSpan.FromSeconds(10));
        var state = await new SqliteSyncStateStore(a.StatePath).LoadAsync(default);

        Assert.Equal(SyncWire.NeedsLibrary, off.State);
        Assert.NotEmpty(state!.Outbox);

        transport.HoldChanges = null;
        await a.Coordinator.EnableAsync("join", SyncRig.Passphrase);
        await a.SettleAsync();
        b.Coordinator.SyncNow();
        await b.SettleAsync();
        Assert.True(b.Rows.Items.ContainsKey("r1"));
    }

    [Fact]
    public async Task A_second_connect_while_the_browser_is_open_is_refused()
    {
        await using var rig = new SyncRig(new FakeSyncStore(), signedIn: false);
        await rig.StartAsync();
        rig.Account.HoldSignIn = new TaskCompletionSource();

        var first = rig.Coordinator.Connect();
        var second = Assert.Throws<SyncRefusedException>(() => rig.Coordinator.Connect());
        var cancelled = rig.Coordinator.CancelSignIn();

        Assert.Equal(SyncWire.SigningIn, first.State);
        Assert.Equal("sign_in_in_progress", second.Code);
        Assert.Equal(409, second.StatusCode);
        Assert.Equal(SyncWire.Off, cancelled.State);
        Assert.Null((await rig.SettleAsync()).SignInError);
    }

    [Fact]
    public async Task A_finished_sign_in_connects_looks_at_the_cloud_and_used_the_translated_pages()
    {
        await using var rig = new SyncRig(new FakeSyncStore(), signedIn: false);
        await rig.StartAsync();

        rig.Coordinator.Connect();
        var status = await rig.WaitForAsync(s => s.Account.Connected && s.State != SyncWire.SigningIn);

        Assert.Equal(SyncWire.NeedsLibrary, status.State);
        Assert.Equal("empty", status.Cloud);
        Assert.Single(rig.Opened);
        Assert.Equal("Verbunden.", rig.Account.LastPages!.SignedIn);
        Assert.Equal(1, rig.Account.Resets);
    }

    [Theory]
    [InlineData(GoogleSignInFailure.Declined, "declined")]
    [InlineData(GoogleSignInFailure.TimedOut, "timedOut")]
    [InlineData(GoogleSignInFailure.ScopeMissing, "scopeMissing")]
    [InlineData(GoogleSignInFailure.Failed, "failed")]
    public async Task Each_sign_in_failure_is_named_in_the_status(GoogleSignInFailure failure, string expected)
    {
        await using var rig = new SyncRig(new FakeSyncStore(), signedIn: false);
        await rig.StartAsync();
        var error = new SyncTransportException(SyncTransportFailure.Unauthorized, "no");
        error.Data[GoogleDesktopSignIn.FailureKey] = failure;
        rig.Account.SignInError = error;

        rig.Coordinator.Connect();
        var status = await rig.WaitForAsync(s => s.State != SyncWire.SigningIn);

        Assert.Equal(expected, status.SignInError);
        Assert.False(status.Account.Connected);
    }

    /// <summary>Holds every changeset upload until released or cancelled.</summary>
    private sealed class HoldingTransport : ISyncTransport
    {
        private readonly ISyncTransport _inner;

        public HoldingTransport(ISyncTransport inner)
        {
            _inner = inner;
        }

        public TaskCompletionSource? HoldChanges { get; set; }

        public TaskCompletionSource Held { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public TransportCapabilities Capabilities => _inner.Capabilities;

        public Task<IReadOnlyList<SyncObjectInfo>> ListAsync(string prefix, string? afterName, CancellationToken cancellationToken) =>
            _inner.ListAsync(prefix, afterName, cancellationToken);

        public Task<byte[]> GetAsync(string name, CancellationToken cancellationToken) => _inner.GetAsync(name, cancellationToken);

        public async Task<bool> PutNewAsync(string name, ReadOnlyMemory<byte> data, CancellationToken cancellationToken)
        {
            if (HoldChanges is { } hold && name.EndsWith(".chg", StringComparison.Ordinal))
            {
                Held.TrySetResult();
                await hold.Task.WaitAsync(cancellationToken);
            }
            return await _inner.PutNewAsync(name, data, cancellationToken);
        }

        public Task DeleteAsync(string name, CancellationToken cancellationToken) => _inner.DeleteAsync(name, cancellationToken);
    }
}
