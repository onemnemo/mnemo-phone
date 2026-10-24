using System;
using System.Diagnostics;

namespace Mnemo.Host.Lifecycle;

/// <summary>Opens links and folders for a shell with no desktop, such as the Android app.</summary>
public interface IExternalLauncher
{
    /// <summary>Hands an http or https link to the system browser. False if nothing took it.</summary>
    bool OpenUrl(Uri url);

    /// <summary>False when the platform has no file manager to show one of the app's folders in.</summary>
    bool CanOpenFolders { get; }
}

/// <summary>
/// Hands links and folders to the operating system. The desktop uses the shell; another shell
/// supplies its own launcher, the same way it supplies its file choosers.
/// </summary>
public sealed class ShellLauncher
{
    private IExternalLauncher? _external;

    public void UseExternal(IExternalLauncher launcher) => _external = launcher;

    public bool CanOpenFolders => _external?.CanOpenFolders ?? true;

    /// <summary>Opens a link that has already passed the scheme check. Throws or returns false on failure.</summary>
    public bool OpenUrl(Uri url)
    {
        if (_external is { } external)
            return external.OpenUrl(url);

        Process.Start(new ProcessStartInfo(url.AbsoluteUri) { UseShellExecute = true });
        return true;
    }

    public void OpenFolder(string path) =>
        Process.Start(new ProcessStartInfo(path) { UseShellExecute = true });
}
