using System.Text.Json.Serialization;

namespace Mnemo.Core.Models;

[JsonConverter(typeof(Serialization.InlineSpanJsonConverter))]
public abstract record InlineSpan
{
    /// <summary>Used only in transient flat strings. Never stored in TextSpan.Text.</summary>
    public const char EquationAtomChar = '\uFFFC';
    public const char FractionAtomChar = '\uFFF9';

    public static TextSpan Plain(string text) => new(text, TextStyle.Default);
}

public sealed record TextSpan(string Text, TextStyle Style = default) : InlineSpan;

public sealed record EquationSpan(string Latex, TextStyle Style = default) : InlineSpan;

public sealed record FractionSpan(int Numerator, int Denominator, TextStyle Style = default) : InlineSpan;
