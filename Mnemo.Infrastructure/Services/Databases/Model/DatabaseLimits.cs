namespace Mnemo.Infrastructure.Services.Databases.Model;

/// <summary>The longest texts a database stores. The web and the CSV import keep to the same ones.</summary>
public static class DatabaseLimits
{
    /// <summary>A property, option or view name.</summary>
    public const int Name = 200;

    /// <summary>The tint id of an option.</summary>
    public const int Color = 32;

    /// <summary>A text, url, email or phone cell.</summary>
    public const int TextCell = 10_000;
}
