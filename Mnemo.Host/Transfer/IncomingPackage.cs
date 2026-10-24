using System.Buffers.Binary;
using System.IO.Compression;
using System.Text.Json;
using Mnemo.Core.Models;
using Mnemo.Host.Contracts;

namespace Mnemo.Host.Transfer;

/// <summary>What a file handed to the app from outside holds, and which import takes it.</summary>
/// <param name="ContentType">The import that takes it: notes, flashcards or mindmaps. Null when refused.</param>
/// <param name="FileName">The name to import it under, always ending in <c>.mnemo</c>. Null when refused.</param>
/// <param name="ErrorCode">Why it is refused, as a host error code. Null when accepted.</param>
public sealed record IncomingPackageCheck(string? ContentType, string? FileName, string? ErrorCode)
{
    public bool IsPackage => ErrorCode is null;
}

/// <summary>
/// Recognises a <c>.mnemo</c> package that another app asked us to open. Such a file often arrives
/// without its extension or under a generic type, so the archive itself decides.
/// </summary>
public static class IncomingPackage
{
    public const string Extension = ".mnemo";

    private const string ManifestPath = "manifest.json";
    private const string PackageFormat = "mnemo-package";
    private const string BackupFormat = "mnemo-backup";
    internal const int MaxManifestBytes = 4 * 1024 * 1024;

    // Far more files than a real package holds, and still a bounded walk for a crafted one.
    internal const int MaxArchiveEntries = 200_000;

    // The smallest central directory record, so a directory under this many bytes per allowed entry
    // cannot hold more entries than the cap, whatever count it declares.
    private const int MinDirectoryRecordBytes = 46;

    // A package with several kinds opens in the first import here that reads one of them.
    private static readonly string[] ContentTypes = ["notes", "flashcards", "mindmaps"];

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    /// <summary>
    /// Reads the file at <paramref name="path"/>. A full profile backup is refused with the code that
    /// sends the user to restore, and anything that is not a package with notes, decks or maps is
    /// refused as an unsupported format. Never throws for a bad file.
    /// </summary>
    public static IncomingPackageCheck Inspect(string path)
    {
        try
        {
            var name = Path.GetFileName(path);
            if (TransferStagingStore.IsProfileBackup(name))
                return Refused(TransferStagingStore.ProfileBackupImportCode);

            var size = new FileInfo(path).Length;
            if (size == 0)
                return Refused("empty_upload");
            if (size > TransferLimits.MaxFileBytes)
                return Refused("file_too_large");

            // Checked from the end records before the reader walks the directory, which it does in full.
            if (!DirectoryWithinCap(path))
                return Refused("unsupported_format");
            using var archive = ZipFile.OpenRead(path);
            var entry = archive.GetEntry(ManifestPath);
            if (entry is null || entry.Length > MaxManifestBytes || ReadManifest(entry) is not { } manifest)
                return Refused("unsupported_format");

            if (string.Equals(manifest.Format, BackupFormat, StringComparison.OrdinalIgnoreCase))
                return Refused(TransferStagingStore.ProfileBackupImportCode);
            if (!string.Equals(manifest.Format, PackageFormat, StringComparison.OrdinalIgnoreCase))
                return Refused("unsupported_format");

            var entries = manifest.Entries ?? [];
            var contentType = ContentTypes.FirstOrDefault(type => entries.Any(e =>
                string.Equals(e?.PayloadType, type, StringComparison.OrdinalIgnoreCase)));
            return contentType is null
                ? Refused("unsupported_format")
                : new IncomingPackageCheck(contentType, PackageFileName(name), null);
        }
        catch (Exception)
        {
            // Whatever a crafted file makes the reader throw, it is not a package we can open.
            return Refused("unsupported_format");
        }
    }

    /// <summary>
    /// True when the end records declare at most <see cref="MaxArchiveEntries"/> entries in a directory
    /// small enough to hold no more. False when they cannot be read.
    /// </summary>
    private static bool DirectoryWithinCap(string path)
    {
        using var file = File.OpenRead(path);
        // The end record is 22 bytes plus a comment of at most 65535.
        var tailLength = (int)Math.Min(file.Length, 22 + ushort.MaxValue);
        var tail = new byte[tailLength];
        file.Seek(-tailLength, SeekOrigin.End);
        file.ReadExactly(tail);

        var end = -1;
        for (var i = tailLength - 22; i >= 0; i--)
        {
            if (BinaryPrimitives.ReadUInt32LittleEndian(tail.AsSpan(i)) == 0x06054b50)
            {
                end = i;
                break;
            }
        }
        if (end < 0)
            return false;

        ulong count = BinaryPrimitives.ReadUInt16LittleEndian(tail.AsSpan(end + 10));
        ulong size = BinaryPrimitives.ReadUInt32LittleEndian(tail.AsSpan(end + 12));
        if (count == ushort.MaxValue || size == uint.MaxValue)
        {
            // A zip64 archive keeps the real figures in a record its locator points at.
            var locator = end - 20;
            if (locator < 0 || BinaryPrimitives.ReadUInt32LittleEndian(tail.AsSpan(locator)) != 0x07064b50)
                return false;
            var recordOffset = BinaryPrimitives.ReadUInt64LittleEndian(tail.AsSpan(locator + 8));
            if (recordOffset > (ulong)file.Length - 56)
                return false;
            var record = new byte[56];
            file.Seek((long)recordOffset, SeekOrigin.Begin);
            file.ReadExactly(record);
            if (BinaryPrimitives.ReadUInt32LittleEndian(record) != 0x06064b50)
                return false;
            count = BinaryPrimitives.ReadUInt64LittleEndian(record.AsSpan(32));
            size = BinaryPrimitives.ReadUInt64LittleEndian(record.AsSpan(40));
        }

        return count <= MaxArchiveEntries && size <= (ulong)MaxArchiveEntries * MinDirectoryRecordBytes;
    }

    /// <summary>The manifest, or null when it holds more than the cap whatever size it declares.</summary>
    private static MnemoPackageManifest? ReadManifest(ZipArchiveEntry entry)
    {
        using var buffer = new MemoryStream();
        using (var stream = entry.Open())
        {
            var chunk = new byte[81920];
            int read;
            while (buffer.Length <= MaxManifestBytes
                && (read = stream.Read(chunk, 0, (int)Math.Min(chunk.Length, MaxManifestBytes + 1 - buffer.Length))) > 0)
            {
                buffer.Write(chunk, 0, read);
            }
        }
        if (buffer.Length > MaxManifestBytes)
            return null;
        buffer.Position = 0;
        return JsonSerializer.Deserialize<MnemoPackageManifest>(buffer, JsonOptions);
    }

    /// <summary>The name with a <c>.mnemo</c> extension, which is what the import picks its reader by.</summary>
    public static string PackageFileName(string? name)
    {
        name = Path.GetFileName(name ?? string.Empty);
        if (name.EndsWith(Extension, StringComparison.OrdinalIgnoreCase))
            return name;
        var stem = Path.GetFileNameWithoutExtension(name).Trim();
        return (stem.Length == 0 ? "import" : stem) + Extension;
    }

    private static IncomingPackageCheck Refused(string code) => new(null, null, code);
}
