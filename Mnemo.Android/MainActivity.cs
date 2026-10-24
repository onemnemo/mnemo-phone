using Android.App;
using Android.Content;
using Android.Content.PM;
using Android.OS;
using Android.Views;
using Android.Webkit;
using Android.Window;
using Microsoft.Extensions.DependencyInjection;
using Mnemo.Host.Lifecycle;
using Mnemo.Host.Startup;

namespace Mnemo.Android;

[Activity(
    Label = "Mnemo",
    MainLauncher = true,
    Exported = true,
    Theme = "@android:style/Theme.DeviceDefault.NoActionBar",
    LaunchMode = LaunchMode.SingleTask,
    ConfigurationChanges = ConfigChanges.Orientation | ConfigChanges.ScreenSize | ConfigChanges.ScreenLayout
        | ConfigChanges.SmallestScreenSize | ConfigChanges.KeyboardHidden | ConfigChanges.UiMode,
    WindowSoftInputMode = SoftInput.AdjustResize)]
// Drive, Gmail and most file managers hand over a .mnemo file under a generic type, often with
// no name in the path, so the generic types are claimed too and the host reads the file to decide.
// Only content URIs are claimed: a file URI could point the app at its own private files.
[IntentFilter([Intent.ActionView], Categories = [Intent.CategoryDefault],
    DataSchemes = ["content"], DataMimeTypes = [MnemoMime, "application/octet-stream", "application/zip"],
    Icon = FileIcon)]
[IntentFilter([Intent.ActionView], Categories = [Intent.CategoryDefault],
    DataSchemes = ["content"], DataHost = "*", DataMimeType = "*/*",
    DataPathSuffix = ".mnemo", DataPathPatterns = [PathOneDot, PathTwoDots, PathThreeDots, PathFourDots],
    Icon = FileIcon)]
[IntentFilter([Intent.ActionView], Categories = [Intent.CategoryDefault],
    DataSchemes = ["content"], DataHost = "*",
    DataPathSuffix = ".mnemo", DataPathPatterns = [PathOneDot, PathTwoDots, PathThreeDots, PathFourDots],
    Icon = FileIcon)]
[IntentFilter([Intent.ActionSend], Categories = [Intent.CategoryDefault],
    DataMimeTypes = [MnemoMime, "application/octet-stream"],
    Icon = FileIcon)]
public sealed class MainActivity : Activity
{
    private const string MnemoMime = "application/x-mnemo";
    private const string FileIcon = "@mipmap/ic_mnemo_file";

    // pathSuffix needs Android 12. Before it, a pattern's wildcard stops at the first dot, so
    // names with more dots need patterns of their own.
    private const string PathOneDot = @".*\\.mnemo";
    private const string PathTwoDots = @".*\\..*\\.mnemo";
    private const string PathThreeDots = @".*\\..*\\..*\\.mnemo";
    private const string PathFourDots = @".*\\..*\\..*\\..*\\.mnemo";

    private static EmbeddedHost? s_host;
    private static readonly SemaphoreSlim s_startLock = new(1, 1);

    private MnemoWebView? _web;
    private AndroidFileDialogs? _dialogs;
    private AppClient? _client;
    private BackCallback? _back;

    protected override void OnCreate(Bundle? savedInstanceState)
    {
        base.OnCreate(savedInstanceState);

        _web = new MnemoWebView(this);
        var settings = _web.Settings;
        settings.JavaScriptEnabled = true;
        settings.DomStorageEnabled = true;
        settings.MediaPlaybackRequiresUserGesture = false;
#if DEBUG
        WebView.SetWebContentsDebuggingEnabled(true);
#endif
        _dialogs = new AndroidFileDialogs(this);
        _client = new AppClient(ApplicationContext!);
        _web.SetWebViewClient(_client);
        _web.SetWebChromeClient(new ChooserClient(_dialogs));
        SetContentView(_web);

        // Targeting a recent Android draws the app under the status and navigation bars, so
        // the web view is inset by whatever the system draws there, and by the keyboard.
        _web.SetOnApplyWindowInsetsListener(new InsetsListener());

        if (OperatingSystem.IsAndroidVersionAtLeast(33))
        {
            _back = new BackCallback(this);
            OnBackInvokedDispatcher.RegisterOnBackInvokedCallback(IOnBackInvokedDispatcher.PriorityDefault, _back);
        }

        _started = StartAsync();

        // A recreated activity gets its first intent again, which was already handled.
        if (savedInstanceState is null && Intent is { } intent
            && (intent.Flags & ActivityFlags.LaunchedFromHistory) == 0)
        {
            _ = OpenIncomingAsync(intent);
        }
    }

    protected override void OnNewIntent(Intent? intent)
    {
        base.OnNewIntent(intent);
        if (intent is null)
            return;
        Intent = intent;
        _ = OpenIncomingAsync(intent);
    }

    private Task _started = Task.CompletedTask;

    /// <summary>Stages a file another app asked us to open and offers it to the page.</summary>
    private async Task OpenIncomingAsync(Intent intent)
    {
        if (IncomingFiles.UriOf(intent) is not { } uri)
            return;

        string? stagingId = null;
        try
        {
            await _started.ConfigureAwait(false);
            if (s_host is null)
            {
                global::Android.Util.Log.Warn("MnemoAndroid", "An opened file arrived but the host did not start.");
            }
            else
            {
                var context = ApplicationContext!;
                stagingId = await Task.Run(() => IncomingFiles.StageAsync(context, uri)).ConfigureAwait(false);
            }
        }
        catch (Exception ex)
        {
            global::Android.Util.Log.Error("MnemoAndroid", $"Could not open a file: {ex}");
        }

        try
        {
            MnemoWebView.OfferPackage(stagingId ?? MnemoWebView.PackageFailed);
            // A page that is not up yet takes it when it starts.
            RunOnUiThread(() => _web?.EvaluateJavascript("window.__mnemoTakePackage && window.__mnemoTakePackage()", null));
        }
        catch (Exception ex)
        {
            global::Android.Util.Log.Error("MnemoAndroid", $"Could not offer an opened file: {ex}");
        }
    }

    protected override void OnDestroy()
    {
        _dialogs?.CancelAll();
        if (OperatingSystem.IsAndroidVersionAtLeast(33) && _back is not null)
            OnBackInvokedDispatcher.UnregisterOnBackInvokedCallback(_back);
        base.OnDestroy();
    }

    public override void OnWindowFocusChanged(bool hasFocus)
    {
        base.OnWindowFocusChanged(hasFocus);
        if (hasFocus)
            HideSystemBars();
    }

    /// <summary>Full screen, with the bars a swipe from the edge away.</summary>
    private void HideSystemBars()
    {
        if (OperatingSystem.IsAndroidVersionAtLeast(30))
        {
            var controller = Window?.InsetsController;
            if (controller is null)
                return;
            controller.Hide(WindowInsets.Type.SystemBars());
            controller.SystemBarsBehavior = (int)WindowInsetsControllerBehavior.ShowTransientBarsBySwipe;
        }
    }

    private async Task StartAsync()
    {
        try
        {
            // Off the UI thread, since the first launch unpacks the assets.
            var url = await Task.Run(() => EnsureHostAsync(this)).ConfigureAwait(false);
            var services = s_host!.Services;
            services.GetRequiredService<NativeFileDialogs>().UseExternal(_dialogs!);
            services.GetRequiredService<ShellLauncher>().UseExternal(new AndroidLauncher(ApplicationContext!));
            _client!.Origin = new Uri(url);
            var cookie = s_host.DocumentCookie;
            // The page holds the API token, so the host hands it only to a request with this cookie.
            RunOnUiThread(() => CookieManager.Instance!.SetCookie(url, cookie, new ValueCallback(() => _web?.LoadUrl(url))));
        }
        catch (Exception ex)
        {
            RunOnUiThread(() => _web?.LoadData(
                "<pre style='white-space:pre-wrap'>" + System.Net.WebUtility.HtmlEncode(ex.ToString()) + "</pre>",
                "text/html", "utf-8"));
        }
    }

    private static async Task<string> EnsureHostAsync(Activity activity)
    {
        await s_startLock.WaitAsync().ConfigureAwait(false);
        try
        {
            if (s_host is not null)
                return s_host.Url;

            AndroidFileDialogs.SweepStaging(activity);
            var data = activity.FilesDir!.AbsolutePath;
            System.Environment.SetEnvironmentVariable("MNEMO_DATA_DIR", Path.Combine(data, "Mnemo"));
            var spaRoot = Path.Combine(data, "wwwroot");
            UnpackAssets(activity, "wwwroot", spaRoot);
            var contentRoot = Path.Combine(data, "content");
            UnpackAssets(activity, "content", contentRoot);
            var typst = Path.Combine(activity.ApplicationInfo!.NativeLibraryDir!, "libtypst.so");

            s_host = await EmbeddedHost.StartAsync(spaRoot, contentRoot, typst, opensIncomingFiles: true).ConfigureAwait(false);
            return s_host.Url;
        }
        finally
        {
            s_startLock.Release();
        }
    }

    /// <summary>Copies one asset folder out of the APK, replacing the previous version.</summary>
    private static void UnpackAssets(Activity activity, string assetDir, string target)
    {
        var stamp = Path.Combine(target, ".version");
        var version = activity.PackageManager!.GetPackageInfo(activity.PackageName!, 0)!.LastUpdateTime.ToString();
        if (File.Exists(stamp) && File.ReadAllText(stamp) == version)
            return;

        if (Directory.Exists(target))
            Directory.Delete(target, recursive: true);
        Directory.CreateDirectory(target);
        CopyAssets(activity.Assets!, assetDir, target);
        File.WriteAllText(stamp, version);
    }

    private static void CopyAssets(global::Android.Content.Res.AssetManager assets, string assetDir, string targetDir)
    {
        foreach (var name in assets.List(assetDir) ?? [])
        {
            var assetPath = assetDir + "/" + name;
            var children = assets.List(assetPath);
            if (children is { Length: > 0 })
            {
                var sub = Path.Combine(targetDir, name);
                Directory.CreateDirectory(sub);
                CopyAssets(assets, assetPath, sub);
            }
            else
            {
                using var input = assets.Open(assetPath);
                using var output = File.Create(Path.Combine(targetDir, name));
                input.CopyTo(output);
            }
        }
    }

    protected override void OnActivityResult(int requestCode, Result resultCode, Intent? data)
    {
        base.OnActivityResult(requestCode, resultCode, data);
        _dialogs?.OnActivityResult(requestCode, resultCode, data);
    }

    // Backgrounded like any other app, so the process and the open editors survive.
    private void GoBack()
    {
        if (_web is { } web && web.CanGoBack())
            web.GoBack();
        else
            MoveTaskToBack(true);
    }

    protected override void OnPause()
    {
        base.OnPause();
        StartFlush();
    }

    protected override void OnStop()
    {
        if (_flush is null)
            StartFlush();
        WaitForFlush();
        base.OnStop();
    }

    /// <summary>How long a backgrounded app waits for the page to write its pending saves.</summary>
    private static readonly TimeSpan FlushWindow = TimeSpan.FromMilliseconds(500);

    private const string FlushListener =
        "addEventListener('message', function f(e) {" +
        " if (e.data !== 'mnemo-flush' || !e.ports[0]) return;" +
        " removeEventListener('message', f);" +
        " var port = e.ports[0];" +
        " Promise.resolve().then(function () { return window.__mnemoFlush && window.__mnemoFlush(); })" +
        ".catch(function () {}).then(function () { port.postMessage('done'); port.close(); });" +
        "});";

    private static HandlerThread? s_bridgeThread;
    private static Handler? s_bridge;

    private ManualResetEventSlim? _flush;
    private DateTime _flushStarted;

    /// <summary>Asks the page to write its debounced saves now, and answers on a port once they are done.</summary>
    /// <remarks>The answer arrives on a thread of its own, so the UI thread can wait for it.</remarks>
    private void StartFlush()
    {
        if (_web is null || _client?.Origin is not { } origin)
            return;

        try
        {
            if (s_bridge is null)
            {
                s_bridgeThread = new HandlerThread("mnemo-flush");
                s_bridgeThread.Start();
                s_bridge = new Handler(s_bridgeThread.Looper!);
            }

            var done = new ManualResetEventSlim(false);
            var ports = _web.CreateWebMessageChannel();
            ports[0].SetWebMessageCallback(new FlushCallback(done), s_bridge);
            _web.EvaluateJavascript(FlushListener, null);
            _web.PostWebMessage(new WebMessage("mnemo-flush", [ports[1]]),
                global::Android.Net.Uri.Parse(origin.GetLeftPart(UriPartial.Authority))!);
            _flush = done;
            _flushStarted = DateTime.UtcNow;
        }
        catch (Java.Lang.Exception)
        {
            _flush = null;
        }
    }

    /// <summary>Holds the process in the foreground for what is left of the flush window.</summary>
    private void WaitForFlush()
    {
        if (_flush is not { } done)
            return;
        _flush = null;
        var left = FlushWindow - (DateTime.UtcNow - _flushStarted);
        var answered = left > TimeSpan.Zero ? done.Wait(left) : done.IsSet;
        global::Android.Util.Log.Info("MnemoAndroid", $"Flush {(answered ? "answered" : "timed out")} after {(DateTime.UtcNow - _flushStarted).TotalMilliseconds:F0} ms");
    }

#pragma warning disable CA1422, CS0672
    // Android 12L and older still deliver back here; newer versions use the callback above.
    public override void OnBackPressed() => GoBack();
#pragma warning restore CA1422, CS0672

    /// <summary>Keeps the app on its own origin and sends every other web link to the browser.</summary>
    private sealed class AppClient(Context context) : WebViewClient
    {
        public Uri? Origin { get; set; }

        public override bool ShouldOverrideUrlLoading(WebView? view, IWebResourceRequest? request)
        {
            var target = request?.Url;
            if (target is null)
                return false;

            if (Origin is { } origin
                && string.Equals(target.Scheme, origin.Scheme, StringComparison.OrdinalIgnoreCase)
                && string.Equals(target.Host, origin.Host, StringComparison.OrdinalIgnoreCase)
                && target.Port == origin.Port)
            {
                return false;
            }

            if (target.Scheme is "http" or "https")
                AndroidLauncher.Open(context, target);
            return true;
        }
    }

    private sealed class BackCallback(MainActivity activity) : Java.Lang.Object, IOnBackInvokedCallback
    {
        public void OnBackInvoked() => activity.GoBack();
    }

    private sealed class FlushCallback(ManualResetEventSlim done) : WebMessagePort.WebMessageCallback
    {
        public override void OnMessage(WebMessagePort? port, WebMessage? message)
        {
            done.Set();
            port?.Close();
        }
    }

    private sealed class ValueCallback(Action action) : Java.Lang.Object, IValueCallback
    {
        public void OnReceiveValue(Java.Lang.Object? value) => action();
    }

    private sealed class ChooserClient(AndroidFileDialogs dialogs) : WebChromeClient
    {
        public override bool OnShowFileChooser(WebView? webView, IValueCallback? filePathCallback, FileChooserParams? fileChooserParams) =>
            filePathCallback is not null && fileChooserParams is not null && dialogs.ShowWebChooser(filePathCallback, fileChooserParams);
    }

    private sealed class InsetsListener : Java.Lang.Object, View.IOnApplyWindowInsetsListener
    {
        public WindowInsets OnApplyWindowInsets(View v, WindowInsets insets)
        {
            if (OperatingSystem.IsAndroidVersionAtLeast(30))
            {
                var bars = insets.GetInsets(WindowInsets.Type.SystemBars() | WindowInsets.Type.DisplayCutout() | WindowInsets.Type.Ime());
                v.SetPadding(bars.Left, bars.Top, bars.Right, bars.Bottom);
                return WindowInsets.Consumed;
            }

#pragma warning disable CA1422
            v.SetPadding(insets.SystemWindowInsetLeft, insets.SystemWindowInsetTop,
                insets.SystemWindowInsetRight, insets.SystemWindowInsetBottom);
            return insets.ConsumeSystemWindowInsets();
#pragma warning restore CA1422
        }
    }
}
