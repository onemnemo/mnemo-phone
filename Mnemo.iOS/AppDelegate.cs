using Foundation;
using UIKit;

namespace Mnemo.iOS;

[Register("AppDelegate")]
public sealed class AppDelegate : UIApplicationDelegate
{
    public override UIWindow? Window { get; set; }

    public override bool FinishedLaunching(UIApplication application, NSDictionary? launchOptions)
    {
        // Before anything can stage a file, so a cold launch from Files stages into the app's own data folder.
        MainViewController.UseDataFolder();
        Window = new UIWindow { RootViewController = new MainViewController() };
        Window.MakeKeyAndVisible();
        return true;
    }

    // iOS gives a backgrounded app a few seconds before it suspends it, so pending edits are saved now.
    public override void DidEnterBackground(UIApplication application) =>
        (Window?.RootViewController as MainViewController)?.FlushBeforeSuspend(application);

    public override void WillEnterForeground(UIApplication application) =>
        (Window?.RootViewController as MainViewController)?.EnsureServerAfterResume();

    // A .mnemo file opened from Files, Mail or a share sheet.
    public override bool OpenUrl(UIApplication app, NSUrl url, NSDictionary options) =>
        (Window?.RootViewController as MainViewController)?.OpenIncomingFile(url) ?? false;

    private static void Main(string[] args) => UIApplication.Main(args, null, typeof(AppDelegate));
}
