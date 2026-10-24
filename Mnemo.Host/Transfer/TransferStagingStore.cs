using Mnemo.Infrastructure.Common;

namespace Mnemo.Host.Transfer;

// Deleting the whole tree while the app is closed loses nothing.
public static class TransferStagingStore
{
    public const string ProfileBackupImportCode = "profile_backup_requires_restore";
    public const string ProfileBackupImportMessage =
        "This is a full backup. Restore it from Settings, under Storage and data.";

    // Long enough to outlast an import dialog left open.
    private static readonly TimeSpan StaleAfter = TimeSpan.FromHours(6);

    public static string Directory => Path.Combine(MnemoAppPaths.GetLocalUserDataRoot(), "transfer-staging");

    // Validating the shape keeps a request from naming a path outside the staging directory.
    public static bool IsValidStagingId(string? stagingId) =>
        stagingId is { Length: 32 } && stagingId.All(Uri.IsHexDigit);

    public static bool IsProfileBackup(string? fileName) =>
        string.Equals(Path.GetExtension(fileName), ".mnemo-backup", StringComparison.OrdinalIgnoreCase);

    // The CSV adapter names the deck after the file so the name must survive staging.
    public static (string StagingId, string Path) CreateUpload(string? originalFileName)
    {
        var stagingId = Guid.NewGuid().ToString("N");
        var directory = Path.Combine(Directory, stagingId);
        System.IO.Directory.CreateDirectory(directory);
        return (stagingId, Path.Combine(directory, SafeFileName(originalFileName)));
    }

    public static string? ResolveUpload(string? stagingId)
    {
        if (!IsValidStagingId(stagingId))
            return null;

        var directory = Path.Combine(Directory, stagingId!);
        if (!System.IO.Directory.Exists(directory))
            return null;

        return System.IO.Directory.EnumerateFiles(directory).FirstOrDefault();
    }

    /// <summary>Files a shell was asked to open by another app, kept apart from dialog uploads.</summary>
    public static string IncomingDirectory => Path.Combine(Directory, "incoming");

    /// <summary>Stages a file another app handed over, the way <see cref="CreateUpload"/> stages an upload.</summary>
    public static (string StagingId, string Path) CreateIncoming(string? originalFileName)
    {
        var stagingId = Guid.NewGuid().ToString("N");
        var directory = Path.Combine(IncomingDirectory, stagingId);
        System.IO.Directory.CreateDirectory(directory);
        return (stagingId, Path.Combine(directory, SafeFileName(originalFileName)));
    }

    /// <summary>The incoming file's path, or null when the id is malformed, gone, or not an incoming one.</summary>
    public static string? ResolveIncoming(string? stagingId)
    {
        if (!IsValidStagingId(stagingId))
            return null;

        var directory = Path.Combine(IncomingDirectory, stagingId!);
        return System.IO.Directory.Exists(directory) ? System.IO.Directory.EnumerateFiles(directory).FirstOrDefault() : null;
    }

    public static void DeleteIncoming(string? stagingId)
    {
        if (!IsValidStagingId(stagingId))
            return;

        TryDelete(() => System.IO.Directory.Delete(Path.Combine(IncomingDirectory, stagingId!), recursive: true));
    }

    /// <summary>
    /// Turns an incoming file into an upload under the same id, named <paramref name="fileName"/>,
    /// without copying it. Returns the upload's path, or null when the file is gone.
    /// </summary>
    public static string? AdoptIncoming(string? stagingId, string fileName)
    {
        if (ResolveIncoming(stagingId) is not { } source)
            return null;

        var directory = Path.Combine(Directory, stagingId!);
        try
        {
            System.IO.Directory.Move(Path.GetDirectoryName(source)!, directory);
            var moved = Path.Combine(directory, Path.GetFileName(source));
            var target = Path.Combine(directory, SafeFileName(fileName));
            if (!string.Equals(moved, target, StringComparison.Ordinal))
                File.Move(moved, target);
            // The sweep ages an upload from now, as it would a fresh one.
            System.IO.Directory.SetLastWriteTimeUtc(directory, DateTime.UtcNow);
            return target;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            DeleteIncoming(stagingId);
            DeleteUpload(stagingId);
            return null;
        }
    }

    /// <summary>Discards a staged upload. Safe to call for an id that is already gone.</summary>
    public static void DeleteUpload(string? stagingId)
    {
        if (!IsValidStagingId(stagingId))
            return;

        TryDelete(() => System.IO.Directory.Delete(Path.Combine(Directory, stagingId!), recursive: true));
    }

    // DeleteOnClose only covers a stream that was opened so this covers the rest.
    public static void TryDeleteFile(string path) => TryDelete(() =>
    {
        if (File.Exists(path))
            File.Delete(path);
    });

    // The name on disk is internal since the download name travels in the header.
    public static string CreateExportPath(string extension)
    {
        System.IO.Directory.CreateDirectory(Directory);
        return Path.Combine(Directory, $"export-{Guid.NewGuid():N}{extension}");
    }

    // Runs on upload rather than on a timer.
    public static void SweepStale()
    {
        if (!System.IO.Directory.Exists(Directory))
            return;

        var cutoff = DateTime.UtcNow - StaleAfter;
        SweepStale(Directory, cutoff);
        // The incoming folder itself stays, and its files age like any other staged file.
        if (System.IO.Directory.Exists(IncomingDirectory))
            SweepStale(IncomingDirectory, cutoff);
    }

    private static void SweepStale(string root, DateTime cutoff)
    {
        foreach (var entry in System.IO.Directory.EnumerateFileSystemEntries(root))
        {
            if (string.Equals(entry, IncomingDirectory, StringComparison.Ordinal))
                continue;
            // Last write time is used since some Linux filesystems report no creation time.
            TryDelete(() =>
            {
                if (System.IO.Directory.Exists(entry))
                {
                    if (System.IO.Directory.GetLastWriteTimeUtc(entry) < cutoff)
                        System.IO.Directory.Delete(entry, recursive: true);
                }
                else if (File.GetLastWriteTimeUtc(entry) < cutoff)
                {
                    File.Delete(entry);
                }
            });
        }
    }

    private static void TryDelete(Action delete)
    {
        try
        {
            delete();
        }
        catch (IOException)
        {
        }
        catch (UnauthorizedAccessException)
        {
        }
    }

    // Adapter resolution keys off the extension so it must be kept.
    private static string SafeFileName(string? originalFileName)
    {
        var name = Path.GetFileName(originalFileName ?? string.Empty);
        foreach (var invalid in Path.GetInvalidFileNameChars())
            name = name.Replace(invalid, '_');

        // The extension is split off first since trimming would turn .csv into csv and break import.
        var extension = Path.GetExtension(name);
        var stem = extension.Length > 0 ? name[..^extension.Length] : name;
        stem = stem.Trim().Trim('.');
        return (string.IsNullOrWhiteSpace(stem) ? "import" : stem) + extension;
    }
}
