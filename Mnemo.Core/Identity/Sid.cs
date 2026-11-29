namespace Mnemo.Core.Identity;

/// <summary>A persisted sid is durable.</summary>
public static class Sid
{
    public const string Alphabet = "23456789abcdefghjkmnpqrstvwxyz";

    public const int BlockLength = 5;

    public const int NoteLength = 6;

    public const int MindmapLength = 6;

    /// <summary>Length is a minimum. Longer ids from a later scheme still validate.</summary>
    public static bool IsWellFormed(string? value, int minLength)
    {
        if (value is null || value.Length < minLength)
            return false;

        foreach (var c in value)
        {
            if (!Alphabet.Contains(c))
                return false;
        }

        return true;
    }

    public static bool IsWellFormedBlockSid(string? value) => IsWellFormed(value, BlockLength);

    public static bool IsWellFormedNoteSid(string? value) => IsWellFormed(value, NoteLength);

    public static bool IsWellFormedMindmapSid(string? value) => IsWellFormed(value, MindmapLength);
}
