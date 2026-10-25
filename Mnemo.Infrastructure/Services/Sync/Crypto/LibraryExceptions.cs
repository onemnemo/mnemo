namespace Mnemo.Infrastructure.Services.Sync.Crypto;

/// <summary>The cloud holds no library, and this device never knew one there.</summary>
public sealed class NoLibraryException : Exception
{
    public NoLibraryException()
        : base("The cloud holds no library to join.")
    {
    }
}

/// <summary>A new library was asked for, but the cloud already holds one.</summary>
public sealed class LibraryExistsException : Exception
{
    public LibraryExistsException()
        : base("The cloud already holds a library.")
    {
    }
}

/// <summary>The cloud holds a different library than the one the saved key ring belongs to.</summary>
public sealed class LibraryChangedException : Exception
{
    public LibraryChangedException()
        : base("The cloud holds a different library than the one this device was linked to.")
    {
    }
}

/// <summary>The saved key ring is missing, unreadable or older than the library, so the passphrase is needed again.</summary>
public sealed class PassphraseNeededException : Exception
{
    public PassphraseNeededException(string message)
        : base(message)
    {
    }
}
