using Foundation;
using Microsoft.Extensions.DependencyInjection;
using Mnemo.Host.Contracts;
using Mnemo.Host.Lifecycle;
using Mnemo.Host.Startup;
using Mnemo.Host.Transfer;
using UIKit;
using WebKit;

namespace Mnemo.iOS;

public sealed class MainViewController : UIViewController
{
    private const int FlushWaitMs = 4000;
    private const string BridgeName = "mnemo";
    // The page reads anything that is not a staging id as a file it could not read.
    private const string PackageFailed = "failed";

    private static readonly SemaphoreSlim s_startLock = new(1, 1);
    private static EmbeddedHost? s_host;

    private WKWebView? _web;
    // Written only on the main thread. Opened files wait for it before they stage.
    private Task _started = Task.CompletedTask;
    // The server's origin for the view, kept apart from s_host, which is null while a restart runs.
    private Uri? _origin;
    // A staged file the page has not taken yet. Only touched on the main thread.
    private string? _pendingPackage;

    /// <summary>Application Support is kept and backed up. Caches and tmp can be purged by the system.</summary>
    public static void UseDataFolder()
    {
        var support = NSFileManager.DefaultManager.GetUrls(NSSearchPathDirectory.ApplicationSupportDirectory, NSSearchPathDomain.User)[0].Path!;
        Environment.SetEnvironmentVariable("MNEMO_DATA_DIR", Path.Combine(support, "Mnemo"));
    }

    public override void ViewDidLoad()
    {
        base.ViewDidLoad();
        var config = new WKWebViewConfiguration { WebsiteDataStore = WKWebsiteDataStore.DefaultDataStore };
        config.UserContentController.AddScriptMessageHandler(new Bridge(this), BridgeName);
        _web = new WKWebView(View!.Bounds, config)
        {
            AutoresizingMask = UIViewAutoresizing.FlexibleDimensions,
            NavigationDelegate = new Navigation(this),
            Opaque = false,
            BackgroundColor = UIColor.SystemBackground,
            Inspectable = ObjCRuntime.Runtime.Arch == ObjCRuntime.Arch.SIMULATOR,
        };
        // The page lays out under the notch and home indicator and pads itself with env(safe-area-inset-*).
        _web.ScrollView.ContentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentBehavior.Never;
        View.AddSubview(_web);
        _started = StartAsync();
    }

    private async Task StartAsync()
    {
        try
        {
            var host = await Task.Run(EnsureHostAsync).ConfigureAwait(false);
            host.Services.GetRequiredService<ShellLauncher>().UseExternal(new IosLauncher());
            var url = new NSUrl(host.Url);
            var origin = new Uri(host.Url);
            // Parsed from the Set-Cookie header, so HttpOnly and SameSite stay as the host set them.
            var cookie = NSHttpCookie.CookiesWithResponseHeaderFields(
                NSDictionary.FromObjectAndKey(new NSString(host.DocumentCookie), new NSString("Set-Cookie")), url)[0];
            InvokeOnMainThread(() =>
            {
                _origin = origin;
                _web!.Configuration.WebsiteDataStore.HttpCookieStore.SetCookie(cookie, () => _web.LoadRequest(new NSUrlRequest(url)));
            });
        }
        catch (Exception ex)
        {
            InvokeOnMainThread(() => _web?.LoadHtmlString(
                "<pre style='white-space:pre-wrap'>" + System.Net.WebUtility.HtmlEncode(ex.ToString()) + "</pre>", null));
        }
    }

    private static async Task<EmbeddedHost> EnsureHostAsync()
    {
        await s_startLock.WaitAsync().ConfigureAwait(false);
        try
        {
            if (s_host is not null)
                return s_host;

            // The bundle is a read-only folder, so the web build and content are served from it in place.
            var bundle = NSBundle.MainBundle.ResourcePath!;
            // No Typst binary: iOS cannot start processes, so PDF export reports itself unavailable.
            s_host = await EmbeddedHost.StartAsync(Path.Combine(bundle, "wwwroot"), Path.Combine(bundle, "content"), typstBinaryPath: null,
                opensIncomingFiles: true).ConfigureAwait(false);
            return s_host;
        }
        finally
        {
            s_startLock.Release();
        }
    }

    /// <summary>Asks the page to save pending edits, inside the background time iOS grants.</summary>
    public void FlushBeforeSuspend(UIApplication application)
    {
        if (_web is null)
            return;
        var task = UIApplication.BackgroundTaskInvalid;
        var done = false;
        void Finish()
        {
            if (done)
                return;
            done = true;
            if (task != UIApplication.BackgroundTaskInvalid)
                application.EndBackgroundTask(task);
        }
        task = application.BeginBackgroundTask(Finish);
        if (task == UIApplication.BackgroundTaskInvalid)
            return;
        // CallAsyncJavaScript waits for the promise. EvaluateJavaScript would return before the save.
        _web.CallAsyncJavaScript("if (window.__mnemoFlush) await window.__mnemoFlush(); return true;", null, null, WKContentWorld.Page,
            (_, _) => Finish());
        NSTimer.CreateScheduledTimer(TimeSpan.FromMilliseconds(FlushWaitMs), _ => Finish());
    }

    /// <summary>Restarts the server and reloads the page when the server no longer answers after a long suspension.</summary>
    /// <remarks>Set as the start task at once, so a file opened right after the resume waits for the check.</remarks>
    public void EnsureServerAfterResume()
    {
        if (s_host is not { } host || _web is null)
            return;
        _started = Task.Run(async () =>
        {
            using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(2) };
            try
            {
                await client.GetAsync(host.Url).ConfigureAwait(false);
                return;
            }
            catch (Exception)
            {
                // The server is gone. It is replaced below.
            }
            await s_startLock.WaitAsync().ConfigureAwait(false);
            try
            {
                // Another restart may already have replaced it. The old host lets go of the database before a new one starts.
                if (!ReferenceEquals(s_host, host))
                    return;
                await host.DisposeAsync().ConfigureAwait(false);
                s_host = null;
            }
            finally
            {
                s_startLock.Release();
            }
            await StartAsync().ConfigureAwait(false);
        });
    }

    /// <summary>Stages a .mnemo file another app handed over and offers it to the page.</summary>
    public bool OpenIncomingFile(NSUrl url)
    {
        if (!url.IsFileUrl || url.Path is not { } source
            || !string.Equals(Path.GetExtension(source), IncomingPackage.Extension, StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }
        _ = StageAndOfferAsync(url, source);
        return true;
    }

    private async Task StageAndOfferAsync(NSUrl url, string source)
    {
        string? stagingId = null;
        try
        {
            await _started.ConfigureAwait(false);
            if (s_host is not null)
                stagingId = await Task.Run(() => StageAsync(url, source)).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            Console.WriteLine($"Mnemo could not open a file: {ex}");
        }
        InvokeOnMainThread(() =>
        {
            _pendingPackage = stagingId ?? PackageFailed;
            OfferPackage();
        });
    }

    /// <summary>
    /// Copies the file into staging and returns its staging id, or null when it cannot be read.
    /// The copy stops one byte past the size limit, so the host still sees that it is too large.
    /// </summary>
    private static async Task<string?> StageAsync(NSUrl url, string source)
    {
        var scoped = url.StartAccessingSecurityScopedResource();
        string? id = null;
        try
        {
            TransferStagingStore.SweepStale();
            (id, var path) = TransferStagingStore.CreateIncoming(Path.GetFileName(source));
            await using (var input = File.OpenRead(source))
            await using (var output = File.Create(path))
            {
                var buffer = new byte[81920];
                var left = TransferLimits.MaxFileBytes + 1;
                int read;
                while (left > 0 && (read = await input.ReadAsync(buffer.AsMemory(0, (int)Math.Min(buffer.Length, left))).ConfigureAwait(false)) > 0)
                {
                    await output.WriteAsync(buffer.AsMemory(0, read)).ConfigureAwait(false);
                    left -= read;
                }
            }
            return id;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            Console.WriteLine($"Mnemo could not read an opened file: {ex.GetType().Name}: {ex.Message}");
            TransferStagingStore.DeleteIncoming(id);
            return null;
        }
        finally
        {
            if (scoped)
                url.StopAccessingSecurityScopedResource();
            DeleteInboxCopy(source);
        }
    }

    // A file opened without open-in-place arrives as a copy in Documents/Inbox, which nothing else removes.
    private static void DeleteInboxCopy(string source)
    {
        // iOS hands the file over under /private/var while Documents resolves to /var, so both lose the prefix.
        static string Plain(string path) => path.StartsWith("/private/", StringComparison.Ordinal) ? path["/private".Length..] : path;
        var documents = NSFileManager.DefaultManager.GetUrls(NSSearchPathDirectory.DocumentDirectory, NSSearchPathDomain.User)[0].Path!;
        var inbox = Plain(Path.Combine(documents, "Inbox")) + Path.DirectorySeparatorChar;
        if (!Plain(Path.GetFullPath(source)).StartsWith(inbox, StringComparison.Ordinal))
            return;
        try
        {
            File.Delete(source);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            Console.WriteLine($"Mnemo could not remove an opened file from the inbox: {ex.Message}");
        }
    }

    // A page that is not up yet has no hook. It asks for the file when it starts.
    private void OfferPackage()
    {
        if (_pendingPackage is not { } offered || _web is null)
            return;
        var script = $"typeof window.__mnemoOpenPackage === 'function' ? (window.__mnemoOpenPackage('{offered}'), true) : false";
        _web.EvaluateJavaScript(script, (result, _) =>
        {
            if (result is NSNumber { BoolValue: true } && _pendingPackage == offered)
                _pendingPackage = null;
        });
    }

    private sealed class Bridge(MainViewController owner) : WKScriptMessageHandler
    {
        public override void DidReceiveScriptMessage(WKUserContentController userContentController, WKScriptMessage message)
        {
            if (message.Body is NSString { } body && body.ToString() == "ready")
                owner.OfferPackage();
        }
    }

    private sealed class Navigation(MainViewController owner) : WKNavigationDelegate
    {
        // iOS ends the web content process under memory pressure. The page comes back from the server.
        public override void ContentProcessDidTerminate(WKWebView webView) => owner._started = owner.StartAsync();

        // Only the app's own server stays in the view. Web links in the page itself go to Safari.
        public override void DecidePolicy(WKWebView webView, WKNavigationAction navigationAction, Action<WKNavigationActionPolicy> decisionHandler)
        {
            var target = navigationAction.Request.Url;
            // Before the first load there is no origin yet, and the only navigation is the error page.
            if (target is null || owner._origin is not { } origin || IsOwnOrigin(target, origin))
            {
                decisionHandler(WKNavigationActionPolicy.Allow);
                return;
            }
            var mainFrame = navigationAction.TargetFrame is null || navigationAction.TargetFrame.MainFrame;
            if (mainFrame && target.Scheme is "http" or "https")
                UIApplication.SharedApplication.OpenUrl(target, new UIApplicationOpenUrlOptions(), null);
            decisionHandler(WKNavigationActionPolicy.Cancel);
        }

        private static bool IsOwnOrigin(NSUrl target, Uri origin) =>
            string.Equals(target.Scheme, origin.Scheme, StringComparison.OrdinalIgnoreCase)
            && string.Equals(target.Host, origin.Host, StringComparison.OrdinalIgnoreCase)
            && (target.Port?.Int32Value ?? -1) == origin.Port;
    }

    /// <summary>Sends links to Safari. The app's folders cannot be shown in another app.</summary>
    private sealed class IosLauncher : IExternalLauncher
    {
        public bool CanOpenFolders => false;

        public bool OpenUrl(Uri url)
        {
            var link = new NSUrl(url.AbsoluteUri);
            NSRunLoop.Main.BeginInvokeOnMainThread(() =>
                UIApplication.SharedApplication.OpenUrl(link, new UIApplicationOpenUrlOptions(), null));
            return true;
        }
    }
}
