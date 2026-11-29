namespace Mnemo.Core.Models.Mindmap;

/// <summary>Unknown discriminators from newer versions deserialize to PlaceholderContent and round trip unchanged. The mapping lives in the infrastructure serializer instead of attributes so the fallback works.</summary>
public interface IElementContent
{
    string TypeDiscriminator { get; }
}
