namespace Mnemo.Infrastructure.Services.ImportExport.Adapters.Anki;

/// <summary>Fields are found by tag because their names are translated.</summary>
internal sealed record AnkiOcclusionNote(
    AnkiOcclusionMapped Mapped,
    int ImageField,
    int? HeaderField,
    IReadOnlyList<int> BackFields,
    int? CommentsField)
{
    private const int OcclusionTag = 0;
    private const int ImageTag = 1;
    private const int HeaderTag = 2;
    private const int BackExtraTag = 3;
    private const int CommentsTag = 4;

    /// <summary>Null for any other note. Also null when no shape can become a mask.</summary>
    public static AnkiOcclusionNote? From(long noteId, string[] fields, AnkiNoteType? type)
    {
        if (type is not { IsImageOcclusion: true }
            || type.FieldIndexByTag(OcclusionTag) is not { } occlusion || occlusion >= fields.Length
            || type.FieldIndexByTag(ImageTag) is not { } image)
            return null;

        var mapped = AnkiOcclusionMapper.Map(noteId, AnkiOcclusionParser.Parse(fields[occlusion]));
        return mapped is null
            ? null
            : new AnkiOcclusionNote(
                mapped,
                image,
                type.FieldIndexByTag(HeaderTag),
                type.FieldIndexByTag(BackExtraTag) is { } backExtra ? [backExtra] : [],
                type.FieldIndexByTag(CommentsTag));
    }

    /// <summary>The note seeds the mask ids.</summary>
    public static AnkiOcclusionNote? FromEnhanced(long noteId, EnhancedLayout layout, IReadOnlyList<AnkiOcclusionShape> shapes) =>
        AnkiOcclusionMapper.Map(noteId, shapes) is { } mapped
            ? new AnkiOcclusionNote(mapped, layout.Image, layout.Header, layout.Back, CommentsField: null)
            : null;
}
