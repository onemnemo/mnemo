using Konscious.Security.Cryptography;

namespace Mnemo.Infrastructure.Services.Sync.Crypto;

/// <summary>
/// Argon2id from a managed implementation. This is the one place that touches the package, so a
/// swap to another implementation changes one file.
/// </summary>
public static class Argon2Kdf
{
    public const string Name = "argon2id-v13";

    /// <summary>The cost a new library uses: 64 MiB, 3 passes, one lane.</summary>
    public const int DefaultMemoryKiB = 64 * 1024;

    public const int DefaultPasses = 3;

    public const int DefaultParallelism = 1;

    /// <summary>The weakest cost a device accepts from a header, so a store cannot ask for a cheap guess.</summary>
    public const int MinimumMemoryKiB = 32 * 1024;

    public const int MinimumPasses = 2;

    /// <summary>The strongest cost a device will run, so a tampered header cannot exhaust memory or time.</summary>
    public const int MaximumMemoryKiB = 1024 * 1024;

    public const int MaximumPasses = 20;

    public const int MaximumParallelism = 8;

    public static byte[] Derive(
        ReadOnlySpan<byte> password,
        byte[] salt,
        int passes,
        int memoryKiB,
        int parallelism,
        int length,
        byte[]? secret = null,
        byte[]? associatedData = null)
    {
        using var argon = new Argon2id(password.ToArray())
        {
            Salt = salt,
            Iterations = passes,
            MemorySize = memoryKiB,
            DegreeOfParallelism = parallelism,
        };
        if (secret is not null)
            argon.KnownSecret = secret;
        if (associatedData is not null)
            argon.AssociatedData = associatedData;
        return argon.GetBytes(length);
    }
}
