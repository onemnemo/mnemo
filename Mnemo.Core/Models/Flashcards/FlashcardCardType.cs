namespace Mnemo.Core.Models.Flashcards;

/// <summary>Types are collection wide. An edit applies to every deck using the type.</summary>
/// <param name="IsBuiltIn">Its generator cannot be edited. That would change the card count of existing facts.</param>
public sealed record FlashcardCardType(
    string Id,
    string Name,
    bool IsBuiltIn,
    IReadOnlyList<FlashcardField> Fields,
    string SortFieldId,
    IReadOnlyList<FlashcardLayout> Layouts,
    string? Generator = null,
    string? GenerateFrom = null,
    DateTimeOffset CreatedAt = default,
    DateTimeOffset UpdatedAt = default)
{
    public const string BasicId = "basic";

    public const string BasicReverseId = "basic-reverse";

    public const string VocabularyId = "vocabulary";

    public const string ClozeId = "cloze";

    public const string BasicFrontFieldId = "front";

    public const string BasicBackFieldId = "back";

    public const string ClozeTextFieldId = "text";

    public const string ClozeExtraFieldId = "extra";

    public const string OcclusionId = "occlusion";

    public const string OcclusionName = "Image occlusion";

    public const string OcclusionImageFieldId = "image";

    public const string OcclusionMasksFieldId = "masks";

    public const string OcclusionFrontFieldId = "front";

    public const string OcclusionBackFieldId = "back";

    public const string RecognitionLayoutId = "recognition";

    public const string RecallLayoutId = "recall";

    public string EffectiveGenerateFrom => string.IsNullOrEmpty(GenerateFrom) ? SortFieldId : GenerateFrom;

    /// <summary>Field and layout ids are stored in every fact and card. Rename only the display name.</summary>
    /// <remarks>Basic and Basic and reverse stay separate types. Switching would change the card count of existing facts.</remarks>
    public static IReadOnlyList<FlashcardCardType> CreateBuiltIns(DateTimeOffset now) =>
    [
        new(
            Id: BasicId,
            Name: "Basic",
            IsBuiltIn: true,
            Fields:
            [
                new FlashcardField(BasicFrontFieldId, "Front", "The question"),
                new FlashcardField(BasicBackFieldId, "Back", "The answer"),
            ],
            SortFieldId: BasicFrontFieldId,
            Layouts: [new FlashcardLayout(RecognitionLayoutId, "Recognition", "{{Front}}", "{{Back}}")],
            CreatedAt: now,
            UpdatedAt: now),
        new(
            Id: BasicReverseId,
            Name: "Basic and reverse",
            IsBuiltIn: true,
            Fields:
            [
                new FlashcardField(BasicFrontFieldId, "Front"),
                new FlashcardField(BasicBackFieldId, "Back"),
            ],
            SortFieldId: BasicFrontFieldId,
            Layouts:
            [
                new FlashcardLayout(RecognitionLayoutId, "Recognition", "{{Front}}", "{{Back}}"),
                new FlashcardLayout(RecallLayoutId, "Recall", "{{Back}}", "{{Front}}"),
            ],
            CreatedAt: now,
            UpdatedAt: now),
        new(
            Id: VocabularyId,
            Name: "Vocabulary",
            IsBuiltIn: true,
            Fields:
            [
                new FlashcardField("word", "Word"),
                new FlashcardField("meaning", "Meaning"),
                new FlashcardField("example", "Example", "A sentence using it, optional"),
            ],
            SortFieldId: "word",
            Layouts:
            [
                new FlashcardLayout(RecognitionLayoutId, "Recognition", "{{Word}}", "{{Meaning}}\n\n{{Example}}"),
                new FlashcardLayout("production", "Production", "{{Meaning}}", "{{Word}}"),
                new FlashcardLayout("in-context", "In context", "{{Example}}", "{{Word}}\n\n{{Meaning}}", Requires: "example"),
            ],
            CreatedAt: now,
            UpdatedAt: now),
        new(
            Id: ClozeId,
            Name: "Cloze",
            IsBuiltIn: true,
            Fields:
            [
                new FlashcardField(ClozeTextFieldId, "Text"),
                new FlashcardField(ClozeExtraFieldId, "Extra", "Shown on every card made from this entry"),
            ],
            SortFieldId: ClozeTextFieldId,
            Layouts: [],
            Generator: FlashcardGenerators.Cloze,
            GenerateFrom: ClozeTextFieldId,
            CreatedAt: now,
            UpdatedAt: now),
        new(
            Id: OcclusionId,
            Name: OcclusionName,
            IsBuiltIn: true,
            Fields:
            [
                new FlashcardField(OcclusionImageFieldId, "Image"),
                new FlashcardField(OcclusionFrontFieldId, "Front", "The question"),
                new FlashcardField(OcclusionBackFieldId, "Back", "Shown with every answer"),
                new FlashcardField(OcclusionMasksFieldId, "Masks"),
            ],
            SortFieldId: OcclusionFrontFieldId,
            Layouts: [],
            Generator: FlashcardGenerators.Occlusion,
            GenerateFrom: OcclusionImageFieldId,
            CreatedAt: now,
            UpdatedAt: now),
    ];
}
