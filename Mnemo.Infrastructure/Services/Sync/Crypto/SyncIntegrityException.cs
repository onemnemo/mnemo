namespace Mnemo.Infrastructure.Services.Sync.Crypto;

/// <summary>
/// A remote object failed to decrypt, did not match the slot it was found in, or is malformed.
/// Treated as tampering or corruption, never retried as if it were a network error.
/// </summary>
public sealed class SyncIntegrityException : Exception
{
    public SyncIntegrityException(string message, Exception? inner = null)
        : base(message, inner)
    {
    }
}
