using System;
using System.Globalization;
using Microsoft.Data.Sqlite;

namespace Mnemo.Infrastructure.Common;

/// <summary>UTC round-trip text sorts lexically. Range scans need no parsing.</summary>
public static class SqlTime
{
    public static string Write(DateTimeOffset value) =>
        value.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture);

    public static DateTimeOffset Read(SqliteDataReader reader, int ordinal) =>
        DateTimeOffset.Parse(reader.GetString(ordinal), CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind);

    public static DateTimeOffset? ReadNullable(SqliteDataReader reader, int ordinal) =>
        reader.IsDBNull(ordinal) ? null : Read(reader, ordinal);
}
