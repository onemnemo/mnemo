namespace Mnemo.Infrastructure.Services.Databases.Model;

/// <summary>
/// The names written to disk for databases. Every list here is append only: a stored name is read
/// by builds that do not know the newer ones, so none is renamed or reused.
/// </summary>
public static class DatabaseNames
{
    /// <summary>The id of the one property that is the row's title. It is never minted.</summary>
    public const string TitlePropertyId = "title";

    /// <summary>The length of a property, option, view, filter or sort id.</summary>
    public const int ItemIdLength = 8;

    public const string PlacementInline = "inline";
    public const string PlacementPage = "page";

    public static class PropertyTypes
    {
        public const string Title = "title";
        public const string Text = "text";
        public const string Number = "number";
        public const string Select = "select";
        public const string Multi = "multi";
        public const string Status = "status";
        public const string Date = "date";
        public const string Check = "check";
        public const string Url = "url";
        public const string Email = "email";
        public const string Phone = "phone";
        public const string Created = "created";
        public const string Edited = "edited";

        /// <summary>
        /// The value tag a property type stores under, or null for a type that stores nothing
        /// (title, created, edited) or a type name this build does not know.
        /// </summary>
        public static string? ValueTagOf(string? type) => type switch
        {
            Text or Number or Select or Multi or Status or Date or Check or Url or Email or Phone => type,
            _ => null,
        };

        /// <summary>Whether this build knows the type name.</summary>
        public static bool IsKnown(string? type) => type is Title or Text or Number or Select or Multi or Status
            or Date or Check or Url or Email or Phone or Created or Edited;
    }

    public static class ValueTags
    {
        public const string Text = "text";
        public const string Url = "url";
        public const string Email = "email";
        public const string Phone = "phone";
        public const string Number = "number";
        public const string Select = "select";
        public const string Status = "status";
        public const string Multi = "multi";
        public const string Date = "date";
        public const string Check = "check";
        public const string Ref = "ref";
    }

    public static class Layouts
    {
        public const string Table = "table";
        public const string Board = "board";
        public const string List = "list";

        /// <summary>Whether this build knows the layout name.</summary>
        public static bool IsKnown(string? layout) => layout is Table or Board or List;
    }

    /// <summary>Where a row opens from a view.</summary>
    public static class OpenModes
    {
        public const string Peek = "peek";
        public const string Page = "page";
    }

    public static class StatusGroups
    {
        public const string Todo = "todo";
        public const string Doing = "doing";
        public const string Done = "done";

        /// <summary>Whether this build knows the group name.</summary>
        public static bool IsKnown(string? group) => group is Todo or Doing or Done;
    }
}
