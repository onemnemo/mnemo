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

/// <summary>
/// An object was sealed with a key this device does not hold yet, for example after another device
/// rotated the key ring. Not tampering: the device has to reopen the library, then retry.
/// </summary>
public sealed class SyncKeyUnavailableException : Exception
{
    public SyncKeyUnavailableException(string message)
        : base(message)
    {
    }
}
