namespace Mnemo.Host.Contracts;

/// <summary>The SPA gets the theme id in lowercase. The database keeps the capitalized name.</summary>
public sealed record AppSettingsDto(string Theme, string Language);

public sealed record AppInfoDto(string Version, bool Dev);
