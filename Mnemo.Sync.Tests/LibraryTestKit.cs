using Mnemo.Sync;
using Mnemo.Sync.Crypto;

namespace Mnemo.Sync.Tests;

/// <summary>Opens the store's library, creating it when there is none, the way the engine tests set devices up.</summary>
public static class LibraryTestKit
{
    public static async Task<LibrarySession> OpenOrCreateAsync(
        ISyncTransport transport,
        string passphrase,
        int pinnedVersion,
        PassphraseKdf? newLibraryKdf,
        CancellationToken cancellationToken,
        int minimumIterations = LibrarySession.MinimumIterations)
    {
        try
        {
            return await LibrarySession.OpenExistingAsync(transport, passphrase, pinnedVersion, cancellationToken, minimumIterations);
        }
        catch (NoLibraryException)
        {
        }
        try
        {
            return await LibrarySession.CreateNewAsync(transport, passphrase, newLibraryKdf, cancellationToken);
        }
        catch (LibraryExistsException)
        {
            return await LibrarySession.OpenExistingAsync(transport, passphrase, pinnedVersion, cancellationToken, minimumIterations);
        }
    }
}
