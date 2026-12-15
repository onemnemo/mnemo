namespace Mnemo.Core.Models;

public abstract record BlockPayload;

public sealed record EmptyPayload : BlockPayload;

public sealed record EquationPayload(string Latex) : BlockPayload;

/// <summary>Crop values are fractions of the natural size. Layout reads Aspect so it never decodes the file.</summary>
public sealed record ImageCrop(double X, double Y, double W, double H, double Aspect);

/// <summary>Crop is written only when set.</summary>
public sealed record ImagePayload(
    string Path = "",
    string Alt = "",
    double Width = 0,
    string Align = "left",
    ImageCrop? Crop = null) : BlockPayload;

public sealed record CodePayload(
    string Language,
    string Source,
    bool Wrap = false,
    bool Numbers = false,
    string Caption = "") : BlockPayload;

public sealed record ChecklistPayload(bool Checked) : BlockPayload;

public sealed record TwoColumnPayload(double SplitRatio = 0.5) : BlockPayload;

/// <summary>The title is always read from the referenced note.</summary>
public sealed record PagePayload(string ReferenceNoteId) : BlockPayload;

public sealed record SketchPayload(
    double Width = 0,
    string Align = "left") : BlockPayload;

/// <summary>Column widths live here because a column has one width. A legacy headerRow or headerCol maps to index 0.</summary>
public sealed record TablePayload(
    IReadOnlyList<double> ColumnWidths,
    IReadOnlyList<bool> HeaderRows,
    IReadOnlyList<bool> HeaderColumns,
    bool FullWidth = false) : BlockPayload;

public sealed record TableCellPayload(string Fill = "") : BlockPayload;

/// <summary>Names the database a <see cref="BlockType.Database"/> block shows. An empty id matches no database.</summary>
public sealed record DatabasePayload(string DatabaseId) : BlockPayload;

public sealed record CalloutPayload(
    string Emoji = "",
    string Tone = "note") : BlockPayload;
