namespace Mnemo.Sync.Crypto;

/// <summary>
/// A remote object failed to decrypt, did not match its slot or is malformed. This means tampering or damage. It is
/// not retried like a network error.
/// </summary>
public sealed class SyncIntegrityException : Exception
{
    public SyncIntegrityException(string message, Exception? inner = null)
        : base(message, inner)
    {
    }
}

/// <summary>
/// An object was sealed with a key this device does not hold yet, for example after another device added one. The
/// device has to open the library again and retry.
/// </summary>
public sealed class SyncKeyUnavailableException : Exception
{
    public SyncKeyUnavailableException(string message)
        : base(message)
    {
    }
}
