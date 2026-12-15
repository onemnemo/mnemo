using System.Text;
using Mnemo.Infrastructure.Services.ImportExport.Adapters.Csv;

namespace Mnemo.Infrastructure.Services.Databases.Import;

/// <summary>A CSV file read for a database import: the header, the records padded to its width, and what was changed on the way.</summary>
public sealed record CsvTable(IReadOnlyList<string> Header, IReadOnlyList<string[]> Rows, IReadOnlyList<string> Warnings);

/// <summary>Why a CSV file cannot become a database. The code is the error the import answers with.</summary>
public sealed class CsvTableException(string code, string message) : Exception(message)
{
    public string Code { get; } = code;
}

public static class CsvTables
{
    /// <summary>More columns than this is refused. A table that wide is not usable as a database.</summary>
    public const int MaxColumns = 200;

    public const string Empty = "csv_empty";
    public const string TooWide = "csv_too_wide";

    public const string ReadAsWindows1252 = "CsvReadAsWindows1252";
    public const string RaggedRows = "CsvRaggedRows";
    public const string UnclosedQuote = "CsvUnclosedQuote";

    private static readonly UTF8Encoding StrictUtf8 = new(encoderShouldEmitUTF8Identifier: false, throwOnInvalidBytes: true);

    /// <summary>
    /// Reads a whole file. Text is UTF-8, with or without a byte order mark, or UTF-16 with one, as Excel's
    /// Unicode Text is. Bytes that are not UTF-8 are
    /// read as Windows-1252, which is what Excel writes on most Western systems, and a warning says so.
    /// The delimiter is guessed from the first lines. The first record is the header. A record that is
    /// empty is dropped, and a record shorter or longer than the header is padded or cut, with a warning.
    /// </summary>
    public static async Task<CsvTable> ReadAsync(byte[] bytes, CancellationToken cancellationToken = default)
    {
        var warnings = new List<string>();
        var text = Decode(bytes, warnings);

        var sample = new List<string>(CsvRecordReader.SniffLineCount);
        using (var lines = new StringReader(text))
        {
            while (sample.Count < CsvRecordReader.SniffLineCount && lines.ReadLine() is { } line)
                sample.Add(line);
        }

        var delimiter = CsvRecordReader.SniffDelimiter(sample);
        var reader = new CsvRecordReader(new StringReader(text), delimiter);
        IReadOnlyList<string>? header = null;
        var rows = new List<string[]>();
        var ragged = false;
        await foreach (var record in reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            if (record.Fields.All(f => f.Length == 0))
                continue;
            if (header is null)
            {
                if (record.Fields.Count > MaxColumns)
                    throw new CsvTableException(TooWide, $"The file has {record.Fields.Count} columns. A database can be made from at most {MaxColumns}.");
                header = record.Fields;
                continue;
            }

            if (record.Fields.Count != header.Count)
                ragged = true;
            var row = new string[header.Count];
            for (var i = 0; i < row.Length; i++)
                row[i] = i < record.Fields.Count ? record.Fields[i] : string.Empty;
            rows.Add(row);
        }

        if (header is null)
            throw new CsvTableException(Empty, "The file has no rows.");
        if (ragged)
            warnings.Add(RaggedRows);
        if (reader.EndedInsideQuotedValue)
            warnings.Add(UnclosedQuote);
        return new CsvTable(header, rows, warnings);
    }

    private static string Decode(byte[] bytes, List<string> warnings)
    {
        if (bytes.Length >= 2 && bytes[0] == 0xFF && bytes[1] == 0xFE)
            return Encoding.Unicode.GetString(bytes, 2, bytes.Length - 2);
        if (bytes.Length >= 2 && bytes[0] == 0xFE && bytes[1] == 0xFF)
            return Encoding.BigEndianUnicode.GetString(bytes, 2, bytes.Length - 2);
        var start = bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF ? 3 : 0;
        try
        {
            return StrictUtf8.GetString(bytes, start, bytes.Length - start);
        }
        catch (DecoderFallbackException)
        {
            Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
            warnings.Add(ReadAsWindows1252);
            return Encoding.GetEncoding(1252).GetString(bytes);
        }
    }
}
