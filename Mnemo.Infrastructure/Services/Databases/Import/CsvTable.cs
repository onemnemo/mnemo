using System.Text;
using Mnemo.Infrastructure.Services.ImportExport.Adapters.Csv;

namespace Mnemo.Infrastructure.Services.Databases.Import;

/// <summary>
/// A CSV file read for a database import. Holds the header, the records padded to its width and what was changed on
/// the way.
/// </summary>
public sealed record CsvTable(IReadOnlyList<string> Header, IReadOnlyList<string[]> Rows, IReadOnlyList<string> Warnings);

/// <summary>Column types and warnings for the entire file without retaining its rows.</summary>
public sealed record CsvPreview(int RowCount, IReadOnlyList<CsvColumn> Columns, IReadOnlyList<string> Warnings);

/// <summary>Why a CSV file cannot become a database. The code is the error the import answers with.</summary>
public sealed class CsvTableException(string code, string message) : Exception(message)
{
    public string Code { get; } = code;
}

public static class CsvTables
{
    /// <summary>More columns than this is refused. A table that wide is not usable as a database.</summary>
    public const int MaxColumns = 200;

    // A one-field record still becomes a full-width row and a separate note.
    private const int MaxRows = 100_000;
    private const int MaxCells = 1_000_000;

    public const string Empty = "csv_empty";
    public const string TooWide = "csv_too_wide";

    public const string ReadAsWindows1252 = "CsvReadAsWindows1252";
    public const string RaggedRows = "CsvRaggedRows";
    public const string UnclosedQuote = "CsvUnclosedQuote";

    private static readonly UTF8Encoding StrictUtf8 = new(encoderShouldEmitUTF8Identifier: false, throwOnInvalidBytes: true);

    /// <summary>
    /// Reads a whole file. Text is UTF-8 with or without a byte order mark, or UTF-16 with one like Excel's Unicode
    /// Text. Bytes that are not UTF-8 are read as Windows-1252 with a warning. Excel writes that on most Western
    /// systems. The delimiter is guessed from the first lines. The first record is the header. An empty record is
    /// dropped. A record shorter or longer than the header is padded or cut with a warning.
    /// </summary>
    public static async Task<CsvTable> ReadAsync(byte[] bytes, CancellationToken cancellationToken = default)
    {
        var rows = new List<string[]>();
        var (header, warnings) = await ScanAsync(bytes, (fields, width) =>
        {
            var row = new string[width];
            for (var i = 0; i < width; i++)
                row[i] = i < fields.Count ? fields[i] : string.Empty;
            rows.Add(row);
        }, cancellationToken).ConfigureAwait(false);
        return new CsvTable(header, rows, warnings);
    }

    /// <summary>Infers types from every non-empty value using the same limits and parser as import.</summary>
    public static async Task<CsvPreview> PreviewAsync(byte[] bytes, CancellationToken cancellationToken = default)
    {
        var types = Enumerable.Range(0, MaxColumns).Select(_ => new CsvTypeDetector.Column()).ToArray();
        var rows = 0;
        var (header, warnings) = await ScanAsync(bytes, (fields, width) =>
        {
            for (var i = 1; i < Math.Min(fields.Count, width); i++)
                types[i].Add(fields[i]);
            rows++;
        }, cancellationToken).ConfigureAwait(false);
        return new CsvPreview(rows, CsvDatabaseBuilder.Columns(header, i => types[i].Type), warnings);
    }

    private static async Task<(IReadOnlyList<string> Header, List<string> Warnings)> ScanAsync(
        byte[] bytes, Action<IReadOnlyList<string>, int> accept, CancellationToken cancellationToken)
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
        var rows = 0;
        var ragged = false;
        try
        {
            await foreach (var record in reader.ReadAsync(cancellationToken, MaxColumns).ConfigureAwait(false))
            {
                if (record.Fields.All(f => f.Length == 0))
                    continue;
                if (header is null)
                {
                    header = record.Fields;
                    continue;
                }

                rows++;
                if (rows > MaxRows || rows > MaxCells / header.Count)
                    throw new CsvTableException("csv_too_large", $"The table exceeds {MaxRows} rows or {MaxCells} cells.");

                ragged |= record.Fields.Count != header.Count;
                accept(record.Fields, header.Count);
            }
        }
        catch (InvalidDataException ex)
        {
            throw new CsvTableException(TooWide, ex.Message);
        }

        if (header is null)
            throw new CsvTableException(Empty, "The file has no rows.");
        if (ragged)
            warnings.Add(RaggedRows);
        if (reader.EndedInsideQuotedValue)
            warnings.Add(UnclosedQuote);
        return (header, warnings);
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
