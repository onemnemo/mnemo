using System.Runtime.CompilerServices;
using System.Text;

namespace Mnemo.Infrastructure.Services.ImportExport.Adapters.Csv;

internal sealed record CsvRecord(IReadOnlyList<string> Fields, int StartLine);

/// <summary>Malformed quote sequences are kept as data so card content is never discarded.</summary>
internal sealed class CsvRecordReader
{
    private const int BufferSize = 4096;

    public const int SniffLineCount = 20;

    /// <summary>A tie is broken in this order. A semicolon is what Excel writes where the comma is the decimal mark.</summary>
    private static readonly char[] Delimiters = [',', ';', '\t'];

    private readonly TextReader _reader;
    private readonly char _delimiter;

    public CsvRecordReader(TextReader reader, char delimiter = ',')
    {
        _reader = reader;
        _delimiter = delimiter;
    }

    /// <summary>A sample nothing splits reads as comma separated. Records are counted because a quoted cell can span lines.</summary>
    public static char SniffDelimiter(IReadOnlyList<string> lines)
    {
        var best = Delimiters[0];
        var bestScore = 0;
        foreach (var delimiter in Delimiters)
        {
            var score = ConsistencyOf(delimiter, lines);
            if (score > bestScore)
            {
                best = delimiter;
                bestScore = score;
            }
        }

        return best;
    }

    /// <summary>An inch mark in unquoted text stays text because a quote opens a cell only where the record reader does.</summary>
    private static int ConsistencyOf(char delimiter, IReadOnlyList<string> lines)
    {
        var byCount = new Dictionary<int, int>();
        var quoted = false;
        var count = 0;
        foreach (var line in lines)
        {
            var atCellStart = true;
            var justClosed = false;
            foreach (var ch in line)
            {
                if (ch == '"')
                {
                    if (quoted)
                    {
                        quoted = false;
                        justClosed = true;
                    }
                    else if (atCellStart || justClosed)
                    {
                        quoted = true;
                        justClosed = false;
                    }
                    else
                    {
                        justClosed = false;
                    }

                    atCellStart = false;
                    continue;
                }

                justClosed = false;
                atCellStart = !quoted && Array.IndexOf(Delimiters, ch) >= 0;
                if (ch == delimiter && !quoted)
                    count++;
            }

            // A line ending inside a quoted cell is still inside the record.
            if (quoted)
                continue;

            if (count > 0)
                byCount[count] = byCount.TryGetValue(count, out var seen) ? seen + 1 : 1;
            count = 0;
        }

        // The sample can stop inside a record. What that record had so far still counts.
        if (count > 0)
            byCount[count] = byCount.TryGetValue(count, out var open) ? open + 1 : 1;

        return byCount.Count == 0 ? 0 : byCount.Values.Max();
    }

    /// <summary>Valid only after enumeration completes.</summary>
    public bool EndedInsideQuotedValue { get; private set; }

    public async IAsyncEnumerable<CsvRecord> ReadAsync(
        [EnumeratorCancellation] CancellationToken cancellationToken = default, int maxFields = int.MaxValue)
    {
        var buffer = new char[BufferSize];
        var value = new StringBuilder();
        var fields = new List<string>();
        var state = State.FieldStart;
        var line = 1;
        var recordStartLine = 1;
        var afterCarriageReturn = false;

        int read;
        while ((read = await _reader.ReadAsync(buffer.AsMemory(), cancellationToken).ConfigureAwait(false)) > 0)
        {
            for (var i = 0; i < read; i++)
            {
                var ch = buffer[i];
                if (fields.Count >= maxFields)
                    throw new InvalidDataException($"A CSV record exceeds {maxFields} fields.");

                if (afterCarriageReturn)
                {
                    afterCarriageReturn = false;
                    if (ch == '\n')
                    {
                        // The second half of a Windows line break is not a break of its own.
                        if (state == State.Quoted)
                            value.Append(ch);
                        continue;
                    }
                }

                if (ch is '\n' or '\r')
                {
                    if (ch == '\r')
                        afterCarriageReturn = true;

                    if (state == State.Quoted)
                    {
                        value.Append(ch);
                        line++;
                        continue;
                    }

                    fields.Add(value.ToString());
                    value.Clear();
                    yield return new CsvRecord(fields, recordStartLine);

                    fields = new List<string>();
                    state = State.FieldStart;
                    line++;
                    recordStartLine = line;
                    continue;
                }

                switch (state)
                {
                    case State.FieldStart:
                        if (ch == '"')
                        {
                            state = State.Quoted;
                        }
                        else if (ch == _delimiter)
                        {
                            fields.Add(value.ToString());
                            value.Clear();
                        }
                        else
                        {
                            value.Append(ch);
                            state = State.Unquoted;
                        }

                        break;

                    case State.Unquoted:
                        if (ch == _delimiter)
                        {
                            fields.Add(value.ToString());
                            value.Clear();
                            state = State.FieldStart;
                        }
                        else
                        {
                            value.Append(ch);
                        }

                        break;

                    case State.Quoted:
                        if (ch == '"')
                            state = State.QuoteInQuoted;
                        else
                            value.Append(ch);

                        break;

                    case State.QuoteInQuoted:
                        if (ch == '"')
                        {
                            // Two quotes inside a quoted value are one literal quote. Reading them
                            // that way anywhere else turns the empty value "" into a stray quote.
                            value.Append('"');
                            state = State.Quoted;
                        }
                        else if (ch == _delimiter)
                        {
                            fields.Add(value.ToString());
                            value.Clear();
                            state = State.FieldStart;
                        }
                        else
                        {
                            value.Append(ch);
                            state = State.Unquoted;
                        }

                        break;
                }
            }
        }

        if (fields.Count >= maxFields)
            throw new InvalidDataException($"A CSV record exceeds {maxFields} fields.");

        EndedInsideQuotedValue = state == State.Quoted;

        if (state == State.FieldStart && fields.Count == 0 && value.Length == 0)
            yield break;

        fields.Add(value.ToString());
        yield return new CsvRecord(fields, recordStartLine);
    }

    private enum State
    {
        FieldStart,
        Unquoted,
        Quoted,
        QuoteInQuoted,
    }
}
