using System.Text;
using Mnemo.Core.Identity;
using Mnemo.Infrastructure.Services.Databases.Import;
using Mnemo.Infrastructure.Services.Databases.Model;

namespace Mnemo.Infrastructure.Tests.Databases;

public sealed class CsvImportTests
{
    [Theory]
    [InlineData("0", true)]
    [InlineData("-12.5", true)]
    [InlineData("0.25", true)]
    [InlineData("123456789012345", true)]
    [InlineData("1234567890123456", false)]
    [InlineData("007", false)]
    [InlineData("+3", false)]
    [InlineData("1e5", false)]
    [InlineData("1,000", false)]
    [InlineData(".5", false)]
    [InlineData("5.", false)]
    [InlineData("NaN", false)]
    [InlineData("٣", false)]
    public void Only_a_plain_decimal_reads_as_a_number(string value, bool number)
    {
        Assert.Equal(number, CsvTypeDetector.TryNumber(value, out _));
    }

    [Theory]
    [InlineData("2026-03-01", "2026-03-01", null)]
    [InlineData("2026-03-01 09:30", "2026-03-01T09:30", null)]
    [InlineData("2026-03-01T09:30:00", "2026-03-01T09:30", null)]
    [InlineData("2026-03-01/2026-03-04", "2026-03-01", "2026-03-04")]
    public void A_date_is_read_in_the_stored_form(string value, string start, string? end)
    {
        Assert.True(CsvTypeDetector.TryDate(value, out var date));
        Assert.Equal(start, date.Start);
        Assert.Equal(end, date.End);
    }

    [Theory]
    [InlineData("2026-03-01T09:30:15")]
    [InlineData("2026-03-01T09:30Z")]
    [InlineData("2026-02-30")]
    [InlineData("2026-03-04/2026-03-01")]
    [InlineData("2026-03-01/2026-03-04T10:00")]
    [InlineData("03/01/2026")]
    public void A_date_that_would_lose_something_stays_text(string value)
    {
        Assert.False(CsvTypeDetector.TryDate(value, out _));
    }

    [Fact]
    public void A_column_is_typed_only_when_every_value_fits()
    {
        Assert.Equal("number", CsvTypeDetector.Detect(["1", "", "2.5"]));
        Assert.Equal("text", CsvTypeDetector.Detect(["1", "two"]));
        Assert.Equal("check", CsvTypeDetector.Detect(["Yes", "no", "TRUE"]));
        Assert.Equal("date", CsvTypeDetector.Detect(["2026-01-01", " 2026-01-02 "]));
        Assert.Equal("text", CsvTypeDetector.Detect(["", " "]));
    }

    [Theory]
    [InlineData(200, 5001)]
    [InlineData(1, 100001)]
    public async Task Sparse_records_are_bounded_by_expanded_cells_and_row_count(int columns, int rows)
    {
        var header = string.Join(',', Enumerable.Repeat("Column", columns));
        var bytes = Encoding.UTF8.GetBytes(header + "\n" + string.Concat(Enumerable.Repeat("x\n", rows)));
        var error = await Assert.ThrowsAsync<CsvTableException>(() => CsvTables.ReadAsync(bytes));
        Assert.Equal("csv_too_large", error.Code);
    }

    [Fact]
    public async Task Preview_matches_import_including_late_type_changes_and_padded_cells()
    {
        var bytes = Encoding.UTF8.GetBytes("Page,Value,Value,Check\n" + string.Concat(Enumerable.Repeat("x,3,7,true\n", 50)) + "last,word\n");
        var preview = await CsvTables.PreviewAsync(bytes);
        var table = await CsvTables.ReadAsync(bytes);

        Assert.Equal(table.Rows.Count, preview.RowCount);
        Assert.Equal(table.Warnings, preview.Warnings);
        Assert.Equal(CsvDatabaseBuilder.Columns(table), preview.Columns);
        Assert.Equal(["title", "text", "number", "check"], preview.Columns.Select(c => c.Type));
    }

    [Fact]
    public async Task Semicolons_ragged_rows_and_quoted_breaks_are_read()
    {
        var table = await CsvTables.ReadAsync(Encoding.UTF8.GetBytes("﻿Name;Note\r\nA;\"one\r\ntwo\"\r\nB\r\n\r\nC;x;extra\r\n"));

        Assert.Equal(["Name", "Note"], table.Header);
        Assert.Equal(3, table.Rows.Count);
        Assert.Equal("one\r\ntwo", table.Rows[0][1]);
        Assert.Equal("", table.Rows[1][1]);
        Assert.Equal(["C", "x"], table.Rows[2]);
        Assert.Contains(CsvTables.RaggedRows, table.Warnings);
    }

    [Fact]
    public async Task The_builder_names_repeats_and_keeps_text_as_written()
    {
        var table = await CsvTables.ReadAsync(Encoding.UTF8.GetBytes("Name,Tag,Tag,,Amount\n  Padded  , a , b ,c,1.50\n"));

        var built = CsvDatabaseBuilder.Build(table, "db", "host", new SidGenerator());

        var names = built.Record.Properties.Select(p => p.Item!.Name).ToList();
        Assert.Equal(["Name", "Tag", "Tag 2", "", "Amount"], names);
        var row = Assert.Single(built.Rows);
        Assert.Equal("Padded", row.Note.Title);
        var tag = built.Record.Properties[1].Item!.Id;
        Assert.Equal(" a ", Assert.IsType<TextCell>(row.Values![tag]).Value);
        Assert.Equal(1.5, Assert.IsType<NumberCell>(row.Values[built.Record.Properties[4].Item!.Id]).Value);
        Assert.Equal(built.Record.Properties.Select(p => p.Item!.Id), built.Record.Views[0].Item!.Visible!);
    }

    [Fact]
    public async Task Long_titles_and_text_are_cut_with_a_warning()
    {
        var csv = $"Name,Body\n{new string('t', 1_200)},{new string('b', 10_500)}\n";
        var built = CsvDatabaseBuilder.Build(await CsvTables.ReadAsync(Encoding.UTF8.GetBytes(csv)), "db", "host", new SidGenerator());

        var row = Assert.Single(built.Rows);
        Assert.Equal(CsvDatabaseBuilder.MaxTitleLength, row.Note.Title.Length);
        Assert.Equal(DatabaseLimits.TextCell, Assert.IsType<TextCell>(Assert.Single(row.Values!).Value).Value.Length);
        Assert.Contains(CsvDatabaseBuilder.TitlesCut, built.Warnings);
        Assert.Contains(CsvDatabaseBuilder.TextCut, built.Warnings);
    }

    [Fact]
    public async Task A_quote_that_is_never_closed_is_reported()
    {
        var table = await CsvTables.ReadAsync(Encoding.UTF8.GetBytes("Name,Note\nA,one\nB,\"stray\nC,three\nD,four\n"));

        Assert.Equal(2, table.Rows.Count);
        Assert.Contains(CsvTables.UnclosedQuote, table.Warnings);
    }

    [Theory]
    [InlineData("utf-16")]
    [InlineData("utf-16BE")]
    public async Task A_utf16_file_with_a_byte_order_mark_is_read(string encoding)
    {
        var text = Encoding.GetEncoding(encoding);
        var bytes = text.GetPreamble().Concat(text.GetBytes("Name\tNote\r\nÅse\t日本\r\n")).ToArray();

        var table = await CsvTables.ReadAsync(bytes);

        Assert.Equal(["Name", "Note"], table.Header);
        Assert.Equal(["Åse", "日本"], Assert.Single(table.Rows));
        Assert.DoesNotContain(CsvTables.ReadAsWindows1252, table.Warnings);
    }

    [Fact]
    public async Task Titles_and_names_keep_to_one_line_and_their_limits()
    {
        var longName = new string('n', 199) + "😀";
        var csv = $"\"Head\r\nline\",{longName},{longName}\n\"Line one\r\n\r\nLine two\",{new string('x', 9_999)}😀,\n";
        var built = CsvDatabaseBuilder.Build(await CsvTables.ReadAsync(Encoding.UTF8.GetBytes(csv)), "db", "host", new SidGenerator());

        var names = built.Record.Properties.Select(p => p.Item!.Name!).ToList();
        Assert.Equal("Head line", names[0]);
        Assert.Equal(new string('n', 199), names[1]);
        Assert.Equal(new string('n', 198) + " 2", names[2]);
        var row = Assert.Single(built.Rows);
        Assert.Equal("Line one Line two", row.Note.Title);
        Assert.Equal(new string('x', 9_999), Assert.IsType<TextCell>(row.Values![built.Record.Properties[1].Item!.Id]).Value);
    }
}
