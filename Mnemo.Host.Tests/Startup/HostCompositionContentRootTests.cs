using Microsoft.Extensions.DependencyInjection;
using Mnemo.Core.Enums;
using Mnemo.Core.Services;
using Mnemo.Host.Composition;
using Mnemo.Infrastructure.Modules.Proofing;
using Mnemo.Infrastructure.Services.Notes.Pdf;
using Xunit;

namespace Mnemo.Host.Tests.Startup;

public sealed class HostCompositionContentRootTests
{
    [Fact]
    public void A_content_root_replaces_the_dictionary_catalog_and_the_typst_provider()
    {
        var services = new ServiceCollection();
        services.AddSingleton<ILoggerService, SilentLogger>();
        services.AddSingleton(new ProofingDictionaryCatalog("beside-the-app"));
        services.AddSingleton(new TypstBinaryProvider("beside-the-app"));
        var root = Path.Combine(Path.GetTempPath(), "mnemo-content-root");
        var binary = Path.Combine(root, "libtypst.so");

        HostComposition.UseContentRoot(services, root, binary);

        Assert.Single(services, d => d.ServiceType == typeof(ProofingDictionaryCatalog));
        Assert.Single(services, d => d.ServiceType == typeof(TypstBinaryProvider));
        using var provider = services.BuildServiceProvider();
        Assert.Equal(Path.Combine(root, "Dictionaries", ProofingDictionaryCatalog.FolderName),
            provider.GetRequiredService<ProofingDictionaryCatalog>().Root);
        var typst = provider.GetRequiredService<TypstBinaryProvider>();
        Assert.Equal(binary, typst.BinaryPath);
        Assert.Equal(Path.Combine(root, "TypstRuntime", "fonts"), typst.FontPath);
    }

    private sealed class SilentLogger : ILoggerService
    {
        public void Log(LogLevel level, string category, string message, Exception? exception = null)
        {
        }
    }
}
