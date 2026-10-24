using Android.Content;
using Mnemo.Host.Lifecycle;

namespace Mnemo.Android;

/// <summary>Sends links to the system browser. Android has no file manager view of the app's private folders.</summary>
internal sealed class AndroidLauncher(Context context) : IExternalLauncher
{
    public bool CanOpenFolders => false;

    public bool OpenUrl(Uri url) => Open(context, global::Android.Net.Uri.Parse(url.AbsoluteUri)!);

    public static bool Open(Context context, global::Android.Net.Uri uri)
    {
        var intent = new Intent(Intent.ActionView, uri).AddFlags(ActivityFlags.NewTask);
        try
        {
            context.StartActivity(intent);
            return true;
        }
        catch (ActivityNotFoundException)
        {
            return false;
        }
    }
}
