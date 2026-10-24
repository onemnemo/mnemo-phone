using System.Net;
using System.Net.Http;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Logging;
using Mnemo.Host.Web;
using Xunit;

namespace Mnemo.Host.Tests.Web;

/// <summary>The per-launch secret the Android shell needs before the page, and with it the token, is served.</summary>
public sealed class SpaDocumentGateTests : IAsyncLifetime
{
    private const string Token = "bearer-token";
    private const string Secret = "launch-secret";

    private readonly string _folder = Directory.CreateTempSubdirectory("mnemo-document-gate").FullName;
    private readonly List<WebApplication> _apps = [];

    public SpaDocumentGateTests()
    {
        File.WriteAllText(Path.Combine(_folder, "index.html"), "<html><head></head><body></body></html>");
        File.WriteAllText(Path.Combine(_folder, "app.js"), "console.log(1)");
    }

    private async Task<HttpClient> StartAsync(string? secret)
    {
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        builder.Logging.ClearProviders();
        var app = builder.Build();
        _apps.Add(app);

        SpaHosting.MapSpa(app, _folder, SpaHosting.LoadTemplatedIndex(_folder, Token), ImageCookie.Mint(5100), secret);

        await app.StartAsync();
        return app.GetTestClient();
    }

    private static async Task<(HttpStatusCode Status, string Body)> GetAsync(HttpClient client, string path, string? cookie)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, path);
        if (cookie is not null) request.Headers.Add("Cookie", cookie);
        using var response = await client.SendAsync(request);
        return (response.StatusCode, await response.Content.ReadAsStringAsync());
    }

    [Theory]
    [InlineData("/")]
    [InlineData("/index.html")]
    [InlineData("/notes/some-note")]
    public async Task Without_the_secret_the_page_is_refused_and_carries_no_token(string path)
    {
        var client = await StartAsync(Secret);

        var (none, noneBody) = await GetAsync(client, path, null);
        var (wrong, _) = await GetAsync(client, path, $"{SpaHosting.DocumentCookieName}=launch-secreX");

        Assert.Equal(HttpStatusCode.Forbidden, none);
        Assert.Equal(HttpStatusCode.Forbidden, wrong);
        Assert.DoesNotContain(Token, noneBody, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("/")]
    [InlineData("/index.html")]
    [InlineData("/notes/some-note")]
    public async Task With_the_secret_the_page_is_served(string path)
    {
        var client = await StartAsync(Secret);

        var (status, body) = await GetAsync(client, path, $"{SpaHosting.DocumentCookieName}={Secret}");

        Assert.Equal(HttpStatusCode.OK, status);
        Assert.Contains(Token, body, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Static_assets_need_no_secret()
    {
        var client = await StartAsync(Secret);

        Assert.Equal(HttpStatusCode.OK, (await GetAsync(client, "/app.js", null)).Status);
    }

    [Fact]
    public async Task Without_a_secret_configured_the_page_is_open_as_before()
    {
        var client = await StartAsync(null);

        var (status, body) = await GetAsync(client, "/", null);

        Assert.Equal(HttpStatusCode.OK, status);
        Assert.Contains(Token, body, StringComparison.Ordinal);
    }

    public Task InitializeAsync() => Task.CompletedTask;

    public async Task DisposeAsync()
    {
        foreach (var app in _apps)
        {
            await app.StopAsync();
            await app.DisposeAsync();
        }

        Directory.Delete(_folder, recursive: true);
    }
}
