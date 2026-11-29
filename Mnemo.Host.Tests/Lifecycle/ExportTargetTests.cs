using System;
using System.IO;
using Mnemo.Host.Lifecycle;

namespace Mnemo.Host.Tests.Lifecycle;

public sealed class ExportTargetTests : IDisposable
{
    private readonly string _folder = Directory.CreateTempSubdirectory("mnemo-export-target").FullName;

    public void Dispose() => Directory.Delete(_folder, recursive: true);

    [Fact]
    public void SplitsAChosenPathIntoAFolderAndAName()
    {
        var chosen = Path.Combine(_folder, "deck.mnemo");

        Assert.True(ExportTarget.TryResolvePath(chosen, ".mnemo", out var target, out var error));

        Assert.Equal(string.Empty, error);
        Assert.Equal(_folder, target!.Directory);
        Assert.Equal(chosen, target.FullPath);
    }

    [Fact]
    public void AppendsTheRequiredExtensionWhenTheNameArrivesWithoutIt()
    {
        Assert.True(ExportTarget.TryResolvePath(Path.Combine(_folder, "deck"), ".mnemo", out var target, out _));

        Assert.Equal(Path.Combine(_folder, "deck.mnemo"), target!.FullPath);
    }

    [Fact]
    public void LeavesTheExtensionAloneWhateverCaseItArrivesIn()
    {
        Assert.True(ExportTarget.TryResolvePath(Path.Combine(_folder, "Deck.MNEMO"), ".mnemo", out var target, out _));

        Assert.Equal(Path.Combine(_folder, "Deck.MNEMO"), target!.FullPath);
    }

    [Fact]
    public void KeepsANameThatMerelyContainsTheExtensionEarlyOn()
    {
        Assert.True(ExportTarget.TryResolvePath(Path.Combine(_folder, "notes.mnemo.backup"), ".mnemo", out var target, out _));

        Assert.Equal(Path.Combine(_folder, "notes.mnemo.backup.mnemo"), target!.FullPath);
    }

    [Fact]
    public void AcceptsAnyNameWhenNoExtensionIsRequired()
    {
        Assert.True(ExportTarget.TryResolvePath(Path.Combine(_folder, "whatever"), requiredExtension: null, out var target, out _));

        Assert.Equal(Path.Combine(_folder, "whatever"), target!.FullPath);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public void RefusesAPathThatNamesNothing(string path)
    {
        Assert.False(ExportTarget.TryResolvePath(path, ".mnemo", out var target, out var error));

        Assert.Null(target);
        Assert.Equal("invalid_directory", error);
    }

    [Fact]
    public void RefusesAPathThatIsNotAbsolute()
    {
        Assert.False(ExportTarget.TryResolvePath("exports/deck.mnemo", ".mnemo", out var target, out var error));

        Assert.Null(target);
        Assert.Equal("invalid_directory", error);
    }

    [Fact]
    public void RefusesAPathThatEndsAtAFolder()
    {
        Assert.False(ExportTarget.TryResolvePath(_folder + Path.DirectorySeparatorChar, ".mnemo", out var target, out var error));

        Assert.Null(target);
        Assert.Equal("invalid_file_name", error);
    }

    [Fact]
    public void RefusesAFolderWhoseParentDoesNotExistEither()
    {
        var nowhere = Path.Combine(_folder, "missing", "deeper", "deck.mnemo");

        Assert.False(ExportTarget.TryResolvePath(nowhere, ".mnemo", out _, out var error));

        Assert.Equal("missing_directory", error);
    }

    [Fact]
    public void AcceptsAFolderThatDoesNotExistYetWhenItsParentDoes()
    {
        var fresh = Path.Combine(_folder, "Exports");

        Assert.True(ExportTarget.TryResolvePath(Path.Combine(fresh, "deck.mnemo"), ".mnemo", out var target, out _));

        Assert.Equal(fresh, target!.Directory);
    }

    [Fact]
    public void NormalizesTraversalOutOfTheFolderItLandsIn()
    {
        var winding = Path.Combine(_folder, "sub", "..", "deck.mnemo");

        Assert.True(ExportTarget.TryResolvePath(winding, ".mnemo", out var target, out _));

        Assert.Equal(_folder, target!.Directory);
        Assert.Equal(Path.Combine(_folder, "deck.mnemo"), target.FullPath);
    }
}
