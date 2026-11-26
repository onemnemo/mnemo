namespace Mnemo.Host.Lifecycle;

/// <summary>
/// Replaces the characters a file name cannot hold on some platform. <c>Path.GetInvalidFileNameChars</c>
/// is only the slash and NUL on macOS and Linux, so an export named after a title would keep
/// <c>: ? * " &lt; &gt; |</c> there and fail once the file reaches a Windows or FAT volume. The set is
/// fixed so a name comes out the same on every platform.
/// </summary>
public static class PortableFileName
{
    private const string Reserved = "\"*/:<>?\\|";

    public static string ReplaceInvalidCharacters(string name)
    {
        var chars = name.ToCharArray();
        for (var i = 0; i < chars.Length; i++)
        {
            if (chars[i] < ' ' || chars[i] == '\u007f' || Reserved.Contains(chars[i]))
                chars[i] = '_';
        }

        return new string(chars);
    }
}
