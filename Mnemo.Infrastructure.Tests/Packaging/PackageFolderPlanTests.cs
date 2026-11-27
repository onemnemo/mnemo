using Mnemo.Core.Enums;
using Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Packaging;

public sealed class PackageFolderPlanTests
{
    private sealed record Pkg(string Id, string? ParentId, string Name);

    private static FolderImportPlan<Pkg> Plan(
        Pkg[] package,
        LiveFolder[] live,
        string[]? held = null,
        string? target = null,
        ImportConflictPolicy policy = ImportConflictPolicy.Skip)
    {
        var next = 0;
        return PackageFolderTree.PlanImport(
            package, f => f.Id, f => f.ParentId, f => f.Name, live,
            new HashSet<string>(held ?? [], StringComparer.Ordinal), target, policy, () => $"fresh{++next}");
    }

    [Fact]
    public void A_nested_package_is_written_parents_first_under_the_remapped_parent()
    {
        var plan = Plan([new Pkg("child", "root", "Child"), new Pkg("root", null, "Root")], []);

        Assert.Equal(["root", "child"], plan.Rows.Select(r => r.FinalId));
        Assert.Equal("root", plan.Rows[1].ParentId);
    }

    [Fact]
    public void A_folder_the_trash_holds_gets_a_fresh_id_and_its_children_follow_it()
    {
        var plan = Plan([new Pkg("root", null, "Root"), new Pkg("child", "root", "Child")], [], held: ["root"]);

        Assert.Equal("fresh1", plan.IdMap["root"]);
        Assert.Equal("fresh1", plan.Rows.Single(r => r.Source.Id == "child").ParentId);
    }

    [Fact]
    public void A_live_folder_is_reused_unless_keep_both_files_a_copy_under_a_destination_outside_it()
    {
        LiveFolder[] live = [new("dest", null, "Dest"), new("other", null, "Other")];

        var reused = Plan([new Pkg("other", null, "Other")], live, target: "dest");
        var copied = Plan([new Pkg("other", null, "Other")], live, target: "dest", policy: ImportConflictPolicy.KeepBoth);

        Assert.Empty(reused.Rows);
        Assert.Equal("other", reused.IdMap["other"]);
        var row = Assert.Single(copied.Rows);
        Assert.Equal("fresh1", row.FinalId);
        Assert.Equal("dest", row.ParentId);
    }

    [Fact]
    public void A_root_whose_parent_is_not_live_goes_to_the_top_and_says_so()
    {
        var plan = Plan([new Pkg("a", "gone", "A")], []);

        var row = Assert.Single(plan.Rows);
        Assert.Null(row.ParentId);
        Assert.Equal("a", Assert.Single(plan.RootedAtTop).Id);
    }

    [Fact]
    public void A_root_that_lost_its_parent_and_joins_a_live_folder_is_still_listed_as_rooted_at_the_top()
    {
        var plan = Plan([new Pkg("a", "gone", "Docs")], [new LiveFolder("live", null, "Docs")]);

        Assert.Empty(plan.Rows);
        Assert.Equal("live", plan.IdMap["a"]);
        Assert.Equal("a", Assert.Single(plan.RootedAtTop).Id);
    }

    [Fact]
    public void A_folder_with_the_name_of_a_live_sibling_joins_it()
    {
        var plan = Plan([new Pkg("a", null, " docs ")], [new LiveFolder("live", null, "Docs")]);

        Assert.Empty(plan.Rows);
        Assert.Equal("live", plan.IdMap["a"]);
    }
}
