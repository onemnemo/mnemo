namespace Mnemo.Host.Lifecycle;

// The set is fixed here because GetInvalidFileNameChars only covers slash and NUL on macOS and Linux.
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
