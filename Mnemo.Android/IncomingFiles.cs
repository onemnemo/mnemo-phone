using Android.Content;
using Mnemo.Host.Contracts;
using Mnemo.Host.Transfer;
using AndroidUri = Android.Net.Uri;

namespace Mnemo.Android;

/// <summary>Files another app asks us to open, copied into the host's transfer staging.</summary>
internal static class IncomingFiles
{
    private const string LogTag = "MnemoAndroid";

    /// <summary>The content URI an open or share intent carries, or null when it carries none.</summary>
    /// <remarks>A file URI is refused, since it could name our own private files.</remarks>
    public static AndroidUri? UriOf(Intent intent)
    {
        var uri = StreamOf(intent);
        return uri?.Scheme == ContentResolver.SchemeContent ? uri : null;
    }

    private static AndroidUri? StreamOf(Intent intent)
    {
        if (intent.Action == Intent.ActionView)
            return intent.Data;
        if (intent.Action != Intent.ActionSend)
            return null;
        if (OperatingSystem.IsAndroidVersionAtLeast(33))
            return intent.GetParcelableExtra(Intent.ExtraStream, Java.Lang.Class.FromType(typeof(AndroidUri))) as AndroidUri;
#pragma warning disable CA1422
        return intent.GetParcelableExtra(Intent.ExtraStream) as AndroidUri;
#pragma warning restore CA1422
    }

    /// <summary>
    /// Copies the file into staging and returns its staging id, or null when it cannot be read.
    /// The copy stops one byte past the size limit, so the host still sees that it is too large.
    /// </summary>
    public static async Task<string?> StageAsync(Context context, AndroidUri uri)
    {
        var resolver = context.ContentResolver!;
        string? id = null;
        try
        {
            var name = NameOf(resolver, uri);
            TransferStagingStore.SweepStale();
            (id, var path) = TransferStagingStore.CreateIncoming(name);
            await using var input = resolver.OpenInputStream(uri) ?? throw new IOException("No stream.");
            await using var output = File.Create(path);
            var buffer = new byte[81920];
            var left = TransferLimits.MaxFileBytes + 1;
            int read;
            while (left > 0 && (read = await input.ReadAsync(buffer.AsMemory(0, (int)Math.Min(buffer.Length, left))).ConfigureAwait(false)) > 0)
            {
                await output.WriteAsync(buffer.AsMemory(0, read)).ConfigureAwait(false);
                left -= read;
            }
            return id;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or Java.Lang.Exception)
        {
            global::Android.Util.Log.Warn(LogTag, $"Could not read an opened file: {ex.GetType().Name}: {ex.Message}");
            TransferStagingStore.DeleteIncoming(id);
            return null;
        }
    }

    private static string NameOf(ContentResolver resolver, AndroidUri uri)
    {
        if (uri.Scheme == ContentResolver.SchemeContent)
        {
            try
            {
                if (AndroidFileDialogs.DisplayName(resolver, uri) is { } name)
                    return name;
            }
            catch (Java.Lang.Exception)
            {
            }
        }
        return Path.GetFileName(uri.LastPathSegment ?? "") is { Length: > 0 } last ? last : "import";
    }
}
