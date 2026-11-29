namespace Mnemo.Core.Models.Statistics;

/// <summary>Restricted set so storage and validation stay predictable.</summary>
public enum StatValueType
{
    Boolean = 0,
    Integer = 1,
    Decimal = 2,
    String = 3,
    DateTime = 4
}
