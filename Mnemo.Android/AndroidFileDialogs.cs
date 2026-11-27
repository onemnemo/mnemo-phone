using Android.App;
using Android.Content;
using Android.Provider;
using Android.Webkit;
using Mnemo.Host.Lifecycle;
using AndroidUri = Android.Net.Uri;

namespace Mnemo.Android;

/// <summary>Android's document chooser, for the host's save and open requests and for web file inputs.</summary>
internal sealed class AndroidFileDialogs : IExternalFileDialogs
{
    private const int SaveRequest = 4101;
    private const int OpenRequest = 4102;
    private const int WebRequest = 4103;

    private readonly Activity _activity;
    private readonly object _gate = new();
    private TaskCompletionSource<AndroidUri?>? _pending;
    private IValueCallback? _webCallback;

    public AndroidFileDialogs(Activity activity) => _activity = activity;

    /// <summary>Where picked files are copied before the host reads them.</summary>
    public static string ImportsDir(Context context) => Path.Combine(context.CacheDir!.AbsolutePath, "imports");

    /// <summary>Where exports are written before they are copied to the chosen document.</summary>
    public static string ExportsDir(Context context) => Path.Combine(context.CacheDir!.AbsolutePath, "exports");

    /// <summary>Removes what an earlier run left in the staging folders.</summary>
    public static void SweepStaging(Context context)
    {
        TryDelete(ImportsDir(context));
        TryDelete(ExportsDir(context));
    }

    public async Task<ExternalSave?> PickSaveAsync(string fileName)
    {
        var intent = new Intent(Intent.ActionCreateDocument)
            .AddCategory(Intent.CategoryOpenable)
            .SetType(MimeFor(fileName))
            .PutExtra(Intent.ExtraTitle, fileName);
        var uri = await LaunchAsync(intent, SaveRequest).ConfigureAwait(false);
        if (uri is null)
            return null;

        var staging = Path.Combine(ExportsDir(_activity), Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(staging);
        return new ExternalSave(Path.Combine(staging, fileName), async path =>
        {
            try
            {
                await using var input = File.OpenRead(path);
                await using var output = OpenForWrite(uri)
                    ?? throw new IOException("The chosen location cannot be written to.");
                await input.CopyToAsync(output).ConfigureAwait(false);
            }
            catch
            {
                DeleteDocument(uri);
                throw;
            }
            finally
            {
                TryDelete(staging);
            }
        }, DisplayName(uri) ?? fileName, () =>
        {
            DeleteDocument(uri);
            TryDelete(staging);
        });
    }

    /// <summary>Removes the empty document the save chooser created for an export that never arrived.</summary>
    private void DeleteDocument(AndroidUri uri)
    {
        try
        {
            DocumentsContract.DeleteDocument(_activity.ContentResolver!, uri);
        }
        catch (Java.Lang.Exception)
        {
        }
    }

    public async Task<string?> PickOpenAsync(string[] extensions)
    {
        var intent = new Intent(Intent.ActionOpenDocument)
            .AddCategory(Intent.CategoryOpenable)
            .SetType("*/*");
        var mimes = extensions.Select(MimeForExtension).OfType<string>().Distinct().ToArray();
        if (mimes.Length > 0)
            intent.PutExtra(Intent.ExtraMimeTypes, mimes);
        var uri = await LaunchAsync(intent, OpenRequest).ConfigureAwait(false);
        if (uri is null)
            return null;

        // Only the latest pick is still needed, so earlier copies go now.
        var imports = ImportsDir(_activity);
        TryDelete(imports);
        var staging = Path.Combine(imports, Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(staging);
        var path = Path.Combine(staging, DisplayName(uri) ?? "import");
        await using var input = _activity.ContentResolver!.OpenInputStream(uri)
            ?? throw new IOException("The chosen file cannot be read.");
        await using var output = File.Create(path);
        await input.CopyToAsync(output).ConfigureAwait(false);
        return path;
    }

    /// <summary>Opens the chooser for a web page's file input. Returns false if it cannot be shown.</summary>
    public bool ShowWebChooser(IValueCallback callback, WebChromeClient.FileChooserParams parameters)
    {
        IValueCallback? previous;
        lock (_gate)
        {
            previous = _webCallback;
            _webCallback = callback;
        }
        previous?.OnReceiveValue(null);

        try
        {
            _activity.StartActivityForResult(parameters.CreateIntent(), WebRequest);
            return true;
        }
        catch (ActivityNotFoundException)
        {
            lock (_gate)
            {
                if (ReferenceEquals(_webCallback, callback))
                    _webCallback = null;
            }
            return false;
        }
    }

    public void OnActivityResult(int requestCode, Result resultCode, Intent? data)
    {
        if (requestCode == WebRequest)
        {
            TakeWebCallback()?.OnReceiveValue(PickedFiles(resultCode, data));
            return;
        }

        if (requestCode is SaveRequest or OpenRequest)
            TakePending()?.TrySetResult(resultCode == Result.Ok ? data?.Data : null);
    }

    // The stock parser reads only the single result, and a chooser asked for several files answers
    // with a list even when one was picked, so a multiple input would otherwise receive nothing.
    private static AndroidUri[]? PickedFiles(Result resultCode, Intent? data)
    {
        if (resultCode == Result.Ok && data?.ClipData is { ItemCount: > 0 } clip)
        {
            var picked = new List<AndroidUri>(clip.ItemCount);
            for (var i = 0; i < clip.ItemCount; i++)
            {
                if (clip.GetItemAt(i)?.Uri is { } uri)
                    picked.Add(uri);
            }
            if (picked.Count > 0)
                return [.. picked];
        }
        return WebChromeClient.FileChooserParams.ParseResult((int)resultCode, data);
    }

    /// <summary>Answers every open chooser as dismissed, for an activity that is going away.</summary>
    public void CancelAll()
    {
        TakeWebCallback()?.OnReceiveValue(null);
        TakePending()?.TrySetResult(null);
    }

    private IValueCallback? TakeWebCallback()
    {
        lock (_gate)
        {
            var callback = _webCallback;
            _webCallback = null;
            return callback;
        }
    }

    private TaskCompletionSource<AndroidUri?>? TakePending()
    {
        lock (_gate)
        {
            var pending = _pending;
            _pending = null;
            return pending;
        }
    }

    private Task<AndroidUri?> LaunchAsync(Intent intent, int requestCode)
    {
        var source = new TaskCompletionSource<AndroidUri?>(TaskCreationOptions.RunContinuationsAsynchronously);
        TaskCompletionSource<AndroidUri?>? previous;
        lock (_gate)
        {
            previous = _pending;
            _pending = source;
        }
        previous?.TrySetResult(null);

        _activity.RunOnUiThread(() =>
        {
            try
            {
                _activity.StartActivityForResult(intent, requestCode);
            }
            catch (ActivityNotFoundException)
            {
                lock (_gate)
                {
                    if (ReferenceEquals(_pending, source))
                        _pending = null;
                }
                source.TrySetResult(null);
            }
        });
        return source.Task;
    }

    private Stream? OpenForWrite(AndroidUri uri)
    {
        try
        {
            return _activity.ContentResolver!.OpenOutputStream(uri, "wt");
        }
        catch (Java.Lang.IllegalArgumentException)
        {
            // Some providers do not know the truncating mode; a freshly created document is empty anyway.
            return _activity.ContentResolver!.OpenOutputStream(uri, "w");
        }
    }

    private string? DisplayName(AndroidUri uri) => DisplayName(_activity.ContentResolver!, uri);

    /// <summary>The name a document provider gives the file, or null when it gives none.</summary>
    public static string? DisplayName(ContentResolver resolver, AndroidUri uri)
    {
        using var cursor = resolver.Query(uri, [IOpenableColumns.DisplayName], null, null, null);
        if (cursor is null || !cursor.MoveToFirst())
            return null;
        var name = cursor.GetString(0);
        return string.IsNullOrWhiteSpace(name) ? null : Path.GetFileName(name);
    }

    private static string MimeFor(string fileName) =>
        MimeForExtension(Path.GetExtension(fileName).TrimStart('.')) ?? "application/octet-stream";

    private static string? MimeForExtension(string extension) =>
        MimeTypeMap.Singleton?.GetMimeTypeFromExtension(extension.ToLowerInvariant());

    private static void TryDelete(string directory)
    {
        try
        {
            if (Directory.Exists(directory))
                Directory.Delete(directory, recursive: true);
        }
        catch (IOException)
        {
        }
        catch (UnauthorizedAccessException)
        {
        }
    }
}
