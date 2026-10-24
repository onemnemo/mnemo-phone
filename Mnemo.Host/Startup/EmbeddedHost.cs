using Microsoft.Extensions.DependencyInjection;
using Mnemo.Core.Services;
using Mnemo.Host.Lifecycle;
using Mnemo.Host.Web;
using Mnemo.Infrastructure.Services;

namespace Mnemo.Host.Startup;

/// <summary>
/// The server without a desktop window, for a shell that supplies its own web view.
/// </summary>
public sealed class EmbeddedHost : IAsyncDisposable
{
    private readonly Program.ServerHandle _server;
    private readonly HostInstanceLock _instanceLock;

    private readonly string _documentSecret;

    private EmbeddedHost(Program.ServerHandle server, HostInstanceLock instanceLock, string documentSecret)
    {
        _server = server;
        _instanceLock = instanceLock;
        _documentSecret = documentSecret;
    }

    /// <summary>The address the shell's web view loads.</summary>
    public string Url => _server.WindowUrl;

    /// <summary>The cookie the web view must hold for <see cref="Url"/> before it loads the page.</summary>
    public string DocumentCookie => $"{SpaHosting.DocumentCookieName}={_documentSecret}; Path=/; HttpOnly; SameSite=Strict";

    public IServiceProvider Services => _server.App.Services;

    /// <param name="spaRoot">Folder holding the built web app, with its index.html.</param>
    /// <param name="contentRoot">Folder holding <c>Dictionaries</c> and <c>TypstRuntime</c>, when they are not beside the app.</param>
    /// <param name="typstBinaryPath">The Typst binary, when it is not under the runtime folder.</param>
    /// <param name="opensIncomingFiles">Whether the shell stages files other apps ask it to open.</param>
    public static async Task<EmbeddedHost> StartAsync(string spaRoot, string? contentRoot = null, string? typstBinaryPath = null,
        bool opensIncomingFiles = false)
    {
        var secret = LocalApiSecurity.MintBearerToken();
        var options = new HostOptions(DevMode: false, DevServerUrl: "", DevApiPort: 0, SpaRootOverride: spaRoot, DevTools: false,
            ContentRoot: contentRoot, TypstBinaryPath: typstBinaryPath, DocumentSecret: secret, OpensIncomingFiles: opensIncomingFiles);
        var logger = new LoggerService();
        var instanceLock = HostInstanceLock.Acquire();
        try
        {
            var server = await Program.StartServerAsync(options, logger, instanceLock).ConfigureAwait(false);
            return new EmbeddedHost(server, instanceLock, secret);
        }
        catch
        {
            instanceLock.Dispose();
            throw;
        }
    }

    public async ValueTask DisposeAsync()
    {
        await _server.App.StopAsync().ConfigureAwait(false);
        await _server.App.DisposeAsync().ConfigureAwait(false);
        _instanceLock.Dispose();
    }
}
