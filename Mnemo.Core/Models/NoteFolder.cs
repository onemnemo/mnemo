using System;

namespace Mnemo.Core.Models;

public class NoteFolder
{
    public string FolderId { get; set; } = Guid.NewGuid().ToString();

    public string Name { get; set; } = string.Empty;

    public string? ParentId { get; set; }

    public int Order { get; set; }
}
