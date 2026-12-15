namespace Mnemo.Core.Models;

/// <summary>
/// A database as Markdown and PDF write it. It holds the properties of the first view with the title first and every
/// row that is not in the trash, in stored order. Values use the text form of the host's <c>CellText</c>.
/// <see cref="Title"/> is the database's own title. It is empty for a page database because the page's title names
/// it. <see cref="Note"/> is a line written under the table. A preview with fewer rows uses it to say so.
/// </summary>
public sealed record DatabaseTable(
    string Title,
    IReadOnlyList<string> Header,
    IReadOnlyList<IReadOnlyList<string>> Rows,
    string? Note = null);
