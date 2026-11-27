using System.Threading.Tasks;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

/// <summary>
/// A template can lay out the answer on the question and hide it with CSS. A field it places only
/// inside a hidden element belongs on the back.
/// </summary>
[Collection(AnkiPackageFixture.TestCollection)]
public sealed class FlashcardAnkiHiddenAnswerTests
{
    private const string FaceCss = """
        .card { color: #123; }
        .face-front .answer-content, .face-back .question-content { visibility: hidden; }
        .note { display: none; }
        """;

    private static AnkiFixtureNoteType Sound(string question, string answer, string css = FaceCss) => new(
        Id: 1700000000020L,
        Name: "Sound",
        FieldNames: ["Symbol", "Name", "Description", "Voicing"],
        Templates: [new AnkiFixtureTemplate("Recognition", question, answer)],
        Css: css);

    private const string Question = """
        <main class="card face-front voicing-{{Voicing}}" data-symbol="{{Symbol}}">
          <div class="tile">{{Symbol}}</div>
          <h1 class="question-content">Identify this sound</h1>
          <h1 class="answer-content">{{Name}}</h1>
          <p class="description answer-content">{{Description}}</p>
        </main>
        """;

    private const string Answer = """
        <main class="card face-back" data-symbol="{{Symbol}}">
          <div class="tile">{{Symbol}}</div>
          <h1 class="question-content">Identify this sound</h1>
          <h1 class="answer-content">{{Name}}</h1>
          <p class="description answer-content">{{Description}}</p>
        </main>
        """;

    private static async Task<(string Front, string Back)> ImportAsync(AnkiFixtureNoteType type)
    {
        var run = await AnkiImportKit.ImportAsync(
            [new AnkiFixtureCard("Sounds", "p", "Voiceless bilabial plosive", NoteType: type, ExtraFields: ["Close both lips.", "Voiceless"])]);
        var card = Assert.Single(run.Cards);
        return (card.Front, card.Back);
    }

    [Fact]
    public async Task Import_FieldsOnlyInsideAnElementTheFrontFaceHides_GoToTheBack()
    {
        var (front, back) = await ImportAsync(Sound(Question, Answer));

        Assert.Equal("p", front);
        Assert.Equal("Voiceless bilabial plosive\n\nClose both lips.", back);
    }

    [Fact]
    public async Task Import_AFieldAlsoShownOutsideTheHiddenElement_StaysOnTheFront()
    {
        var question = Question.Replace("<div class=\"tile\">{{Symbol}}</div>", "<div class=\"tile\">{{Symbol}}</div><b>{{Name}}</b>");

        var (front, _) = await ImportAsync(Sound(question, Answer));

        Assert.Equal("p\n\nVoiceless bilabial plosive", front);
    }

    [Fact]
    public async Task Import_AHiddenElementThatHoldsNoField_ChangesNothing()
    {
        var question = "<main class=\"card face-front\"><div class=\"tile\">{{Symbol}}</div><p class=\"answer-content\">Give its name</p><p class=\"note\">tip</p>{{Name}}</main>";

        var (front, back) = await ImportAsync(Sound(question, Answer));

        Assert.Equal("p\n\nVoiceless bilabial plosive", front);
        Assert.Equal("Close both lips.", back);
    }

    [Fact]
    public async Task Import_ACssRuleItCannotReadHidesNothing()
    {
        var (front, _) = await ImportAsync(Sound(Question, Answer, ".face-front > .answer-content:not(.x), #a { visibility: hidden }"));

        Assert.Equal("p\n\nVoiceless bilabial plosive\n\nClose both lips.", front);
    }

    [Fact]
    public async Task Import_AFieldTheAnswerDoesNotShow_StaysOnTheFront()
    {
        var answer = Answer.Replace("<p class=\"description answer-content\">{{Description}}</p>", string.Empty);

        var (front, back) = await ImportAsync(Sound(Question, answer));

        Assert.Equal("p\n\nClose both lips.", front);
        Assert.Equal("Voiceless bilabial plosive", back);
    }

    [Fact]
    public async Task Import_AFieldTheAnswerAlsoHides_StaysOnTheFront()
    {
        var answer = Answer.Replace("<h1 class=\"answer-content\">{{Name}}</h1>", "<h1 class=\"question-content\">{{Name}}</h1>");

        var (front, _) = await ImportAsync(Sound(Question, answer));

        Assert.Contains("Voiceless bilabial plosive", front);
    }

    [Fact]
    public async Task Import_ARuleThatShowsTheSameElementAgain_IsNotTrustedToHideIt()
    {
        var (front, _) = await ImportAsync(Sound(Question, Answer, FaceCss + "\n.face-front .answer-content { visibility: visible; }"));

        Assert.Equal("p\n\nVoiceless bilabial plosive\n\nClose both lips.", front);
    }

    [Theory]
    [InlineData(".fact-row { display: grid; gap: 4px; }")]
    [InlineData(".answer-content { visibility: visible; }")]
    public async Task Import_ALaterRuleThatDoesNotUndoTheHiding_StillHides(string extra)
    {
        var (front, _) = await ImportAsync(Sound(Question, Answer, FaceCss + "\n" + extra));

        Assert.Equal("p", front);
    }

    [Fact]
    public async Task Import_AFooterHiddenOnTheFrontWhileItsLayoutRuleSetsDisplay_GoesToTheBack()
    {
        var css = ".face-front .fact-row { visibility: hidden; }\n.fact-row { display: grid; }";
        var question = "<main class=\"card face-front\"><div>{{Symbol}}</div><footer class=\"fact-row\"><p>{{Name}}</p><p>{{Description}}</p></footer></main>";
        var answer = "<main class=\"card face-back\"><div>{{Symbol}}</div><footer class=\"fact-row\"><p>{{Name}}</p><p>{{Description}}</p></footer></main>";

        var (front, back) = await ImportAsync(Sound(question, answer, css));

        Assert.Equal("p", front);
        Assert.Equal("Voiceless bilabial plosive\n\nClose both lips.", back);
    }

    [Fact]
    public async Task Import_ARuleInsideAMediaBlock_HidesNothing()
    {
        var (front, _) = await ImportAsync(Sound(Question, Answer, "@media (max-width: 600px) { .face-front .answer-content { display: none; } }"));

        Assert.Equal("p\n\nVoiceless bilabial plosive\n\nClose both lips.", front);
    }
}
