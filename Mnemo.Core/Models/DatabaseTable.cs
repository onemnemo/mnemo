namespace Mnemo.Core.Models;

/// <summary>
/// A database as Markdown and PDF write it: the first view's properties, title first, over every row the trash does
/// not hold, in stored order. Values are in the text form of the host's <c>CellText</c>. <see cref="Title"/> is the
/// database's own title, empty for a page database, which the page's title names. <see cref="Note"/> is a line
/// written under the table, such as the one a preview with fewer rows carries.
/// </summary>
public sealed record DatabaseTable(
    string Title,
    IReadOnlyList<string> Header,
    IReadOnlyList<IReadOnlyList<string>> Rows,
    string? Note = null);
