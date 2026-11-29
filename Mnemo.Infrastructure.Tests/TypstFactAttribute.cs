namespace Mnemo.Infrastructure.Tests;

public sealed class TypstFactAttribute : FactAttribute
{
    public TypstFactAttribute()
    {
        if (!NoteTypstToolchain.Available)
            Skip = "The vendored Typst binary is not present. Run scripts/restore-typst to compile against it.";
    }
}
