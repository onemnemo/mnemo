using System.Reflection;
using Mnemo.Infrastructure.Services.Databases.Model;

namespace Mnemo.Infrastructure.Tests.Databases;

public sealed class DatabaseNamesTests
{
    private static string[] ConstantsOf(Type type) =>
    [
        .. type.GetFields(BindingFlags.Public | BindingFlags.Static)
            .Where(f => f.IsLiteral && f.FieldType == typeof(string))
            .Select(f => (string)f.GetRawConstantValue()!),
    ];

    [Fact]
    public void Every_property_type_constant_is_known()
    {
        var names = ConstantsOf(typeof(DatabaseNames.PropertyTypes));

        Assert.Equal(13, names.Length);
        Assert.All(names, name => Assert.True(DatabaseNames.PropertyTypes.IsKnown(name), name));
    }

    [Fact]
    public void Every_status_group_constant_is_known()
    {
        var names = ConstantsOf(typeof(DatabaseNames.StatusGroups));

        Assert.Equal(3, names.Length);
        Assert.All(names, name => Assert.True(DatabaseNames.StatusGroups.IsKnown(name), name));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("hologram")]
    [InlineData("Text")]
    public void Other_names_are_not_known(string? name)
    {
        Assert.False(DatabaseNames.PropertyTypes.IsKnown(name));
        Assert.False(DatabaseNames.StatusGroups.IsKnown(name));
    }
}
