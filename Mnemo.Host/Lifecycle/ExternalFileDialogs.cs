using System.Collections.Concurrent;

namespace Mnemo.Host.Lifecycle;

/// <summary>A save chooser a shell other than the desktop window provides.</summary>
/// <param name="StagingPath">Where the host writes the file.</param>
/// <param name="CompleteAsync">Moves the written file to the place the user chose.</param>
/// <param name="DisplayName">What the SPA names as the saved file, since the staging path is gone by then.</param>
/// <param name="Abandon">Undoes the choice when no file will follow, such as removing an empty document the chooser created.</param>
public sealed record ExternalSave(string StagingPath, Func<string, Task> CompleteAsync, string? DisplayName = null, Action? Abandon = null);

/// <summary>Choosers for a shell with no desktop window, such as the Android app.</summary>
public interface IExternalFileDialogs
{
    Task<ExternalSave?> PickSaveAsync(string fileName);

    /// <summary>Returns a local copy of the chosen file, or null if the chooser was dismissed.</summary>
    /// <param name="extensions">Bare suffixes the file is expected to carry.</param>
    Task<string?> PickOpenAsync(string[] extensions);
}

/// <summary>What still has to happen to a staged export once the host has written it.</summary>
/// <remarks>An entry nobody claimed within the grant lifetime is abandoned, since its grant has lapsed.</remarks>
internal static class ExportSinks
{
    private sealed record Entry(ExternalSave Save, DateTimeOffset Registered, bool Claimed);

    private static readonly ConcurrentDictionary<string, Entry> Pending = new(StringComparer.OrdinalIgnoreCase);

    public static void Register(ExternalSave save)
    {
        Sweep(DateTimeOffset.UtcNow);
        Pending[Path.GetFullPath(save.StagingPath)] = new Entry(save, DateTimeOffset.UtcNow, Claimed: false);
        _ = Task.Delay(ExportGrants.DefaultLifetime + TimeSpan.FromSeconds(1))
            .ContinueWith(_ => Sweep(DateTimeOffset.UtcNow), TaskScheduler.Default);
    }

    /// <summary>Stops the lapse clock once a grant for the path has been spent and the export is under way.</summary>
    public static void MarkClaimed(string path)
    {
        var key = Path.GetFullPath(path);
        if (Pending.TryGetValue(key, out var entry))
            Pending.TryUpdate(key, entry with { Claimed = true }, entry);
    }

    public static ExternalSave? Take(string path) =>
        Pending.TryRemove(Path.GetFullPath(path), out var entry) ? entry.Save : null;

    /// <summary>Drops the entry for an export that will not complete and undoes its choice.</summary>
    public static void Abandon(string path)
    {
        if (Pending.TryRemove(Path.GetFullPath(path), out var entry))
            RunAbandon(entry.Save);
    }

    internal static void Sweep(DateTimeOffset now)
    {
        foreach (var (key, entry) in Pending)
        {
            if (!entry.Claimed && entry.Registered + ExportGrants.DefaultLifetime <= now
                && Pending.TryRemove(new KeyValuePair<string, Entry>(key, entry)))
            {
                RunAbandon(entry.Save);
            }
        }
    }

    private static void RunAbandon(ExternalSave save)
    {
        try
        {
            save.Abandon?.Invoke();
        }
        catch (Exception)
        {
            // Best effort: what is left behind is an empty file the user can delete.
        }
    }
}
