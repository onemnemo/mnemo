namespace Mnemo.Host.Contracts;

internal static class DtoTime
{
    /// <summary>Stamps an unspecified kind as UTC so the JSON carries the trailing Z.</summary>
    public static DateTime AsUtc(DateTime value) => value.Kind switch
    {
        DateTimeKind.Utc => value,
        DateTimeKind.Local => value.ToUniversalTime(),
        _ => DateTime.SpecifyKind(value, DateTimeKind.Utc),
    };
}
