using System.Buffers.Binary;
using System.IO.Compression;
using System.Net;
using System.Net.Http.Json;
using System.Text;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Host.Transfer;

namespace Mnemo.Host.Tests.Transfer;

public sealed class IncomingPackageTests : IAsyncDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), $"mnemo_incoming_{Guid.NewGuid():N}");
    private readonly List<string> _staged = [];
    private WebApplication? _app;

    public IncomingPackageTests() => Directory.CreateDirectory(_dir);

    [Theory]
    [InlineData(new[] { "notes", "proofing" }, "notes")]
    [InlineData(new[] { "flashcards" }, "flashcards")]
    [InlineData(new[] { "mindmaps" }, "mindmaps")]
    [InlineData(new[] { "mindmaps", "flashcards", "notes" }, "notes")]
    [InlineData(new[] { "mindmaps", "flashcards" }, "flashcards")]
    public void APackageOpensInTheImportForItsFirstKind(string[] payloads, string expected)
    {
        var check = IncomingPackage.Inspect(Package("biology.mnemo", payloads));

        Assert.True(check.IsPackage);
        Assert.Equal(expected, check.ContentType);
        Assert.Equal("biology.mnemo", check.FileName);
    }

    [Fact]
    public void APackageWithoutItsExtensionStillOpensUnderOne()
    {
        var check = IncomingPackage.Inspect(Package("document", ["notes"]));

        Assert.Equal("notes", check.ContentType);
        Assert.Equal("document.mnemo", check.FileName);
    }

    [Fact]
    public void ABackupIsSentToRestoreByItsName()
    {
        var check = IncomingPackage.Inspect(Package("profile.mnemo-backup", ["notes"]));

        Assert.Equal(TransferStagingStore.ProfileBackupImportCode, check.ErrorCode);
    }

    [Fact]
    public void ABackupRenamedToAPackageIsSentToRestoreByItsManifest()
    {
        var path = Zip("profile.mnemo", """{ "format": "mnemo-backup", "formatVersion": 1, "entries": [] }""");

        Assert.Equal(TransferStagingStore.ProfileBackupImportCode, IncomingPackage.Inspect(path).ErrorCode);
    }

    [Fact]
    public void AZipThatIsNotAPackageIsRefused()
    {
        Assert.Equal("unsupported_format", IncomingPackage.Inspect(Zip("photos.mnemo", null)).ErrorCode);
        Assert.Equal("unsupported_format", IncomingPackage.Inspect(Zip("other.mnemo", """{ "format": "something-else" }""")).ErrorCode);
    }

    [Fact]
    public void APackageWithNothingToImportIsRefused()
    {
        Assert.Equal("unsupported_format", IncomingPackage.Inspect(Package("settings.mnemo", ["settings"])).ErrorCode);
    }

    [Theory]
    [InlineData("""{ "format": "mnemo-package", "entries": null }""")]
    [InlineData("""{ "format": "mnemo-package", "entries": [null] }""")]
    [InlineData("""{ "format": "mnemo-package", "entries": "notes" }""")]
    [InlineData("""{ "format": null, "entries": [] }""")]
    [InlineData("null")]
    [InlineData("{ not json")]
    public void AManifestWithMissingOrBrokenPartsIsRefusedWithoutThrowing(string manifest)
    {
        Assert.Equal("unsupported_format", IncomingPackage.Inspect(Zip("broken.mnemo", manifest)).ErrorCode);
    }

    [Fact]
    public void ANullEntryBesideARealOneIsSkipped()
    {
        var path = Zip("mixed.mnemo", """{ "format": "mnemo-package", "entries": [null, { "payloadType": "mindmaps" }] }""");

        Assert.Equal("mindmaps", IncomingPackage.Inspect(path).ContentType);
    }

    [Fact]
    public void AManifestOverTheCapIsRefused()
    {
        var path = Zip("large.mnemo", LargeManifest());

        Assert.Equal("unsupported_format", IncomingPackage.Inspect(path).ErrorCode);
    }

    [Fact]
    public void AManifestThatUnderstatesItsSizeIsStillCappedByWhatItHolds()
    {
        var path = Zip("lying.mnemo", LargeManifest());
        DeclareSize(path, "manifest.json", 64);
        using (var archive = ZipFile.OpenRead(path))
            Assert.Equal(64, archive.GetEntry("manifest.json")!.Length);

        Assert.Equal("unsupported_format", IncomingPackage.Inspect(path).ErrorCode);
    }

    [Fact]
    public void AnArchiveWithTooManyFilesIsRefused()
    {
        var path = Path.Combine(_dir, "crowded.mnemo");
        using (var archive = ZipFile.Open(path, ZipArchiveMode.Create))
        {
            using (var writer = new StreamWriter(archive.CreateEntry("manifest.json").Open()))
                writer.Write("""{ "format": "mnemo-package", "entries": [{ "payloadType": "notes" }] }""");
            for (var i = 0; i < IncomingPackage.MaxArchiveEntries; i++)
                archive.CreateEntry($"f{i}", CompressionLevel.NoCompression);
        }

        Assert.Equal("unsupported_format", IncomingPackage.Inspect(path).ErrorCode);
    }

    [Fact]
    public void AnArchiveThatUnderstatesItsFileCountIsStillRefused()
    {
        var path = Path.Combine(_dir, "understated.mnemo");
        using (var archive = ZipFile.Open(path, ZipArchiveMode.Create))
        {
            using (var writer = new StreamWriter(archive.CreateEntry("manifest.json").Open()))
                writer.Write("""{ "format": "mnemo-package", "entries": [{ "payloadType": "notes" }] }""");
            for (var i = 0; i < IncomingPackage.MaxArchiveEntries; i++)
                archive.CreateEntry($"f{i}", CompressionLevel.NoCompression);
        }
        var bytes = File.ReadAllBytes(path);
        var record = bytes.AsSpan().LastIndexOf([(byte)0x50, (byte)0x4b, (byte)0x06, (byte)0x06]);
        Assert.True(record >= 0);
        BinaryPrimitives.WriteUInt64LittleEndian(bytes.AsSpan(record + 24), 2);
        BinaryPrimitives.WriteUInt64LittleEndian(bytes.AsSpan(record + 32), 2);
        File.WriteAllBytes(path, bytes);

        Assert.Equal("unsupported_format", IncomingPackage.Inspect(path).ErrorCode);
    }

    [Fact]
    public void AFileOverTheSizeLimitIsRefusedUnread()
    {
        var path = Path.Combine(_dir, "huge.mnemo");
        using (var file = File.Create(path))
            file.SetLength(TransferLimits.MaxFileBytes + 1);

        Assert.Equal("file_too_large", IncomingPackage.Inspect(path).ErrorCode);
    }

    [Fact]
    public void AFileThatIsNotAZipIsRefused()
    {
        var path = Path.Combine(_dir, "notes.mnemo");
        File.WriteAllText(path, "# Not a package");
        var empty = Path.Combine(_dir, "empty.mnemo");
        File.WriteAllBytes(empty, []);

        Assert.Equal("unsupported_format", IncomingPackage.Inspect(path).ErrorCode);
        Assert.Equal("empty_upload", IncomingPackage.Inspect(empty).ErrorCode);
        Assert.Equal("unsupported_format", IncomingPackage.Inspect(Path.Combine(_dir, "missing.mnemo")).ErrorCode);
    }

    [Theory]
    [InlineData("deck.mnemo", "deck.mnemo")]
    [InlineData("deck.MNEMO", "deck.MNEMO")]
    [InlineData("deck.zip", "deck.mnemo")]
    [InlineData("", "import.mnemo")]
    [InlineData(null, "import.mnemo")]
    public void ThePackageNameAlwaysCarriesTheExtension(string? name, string expected) =>
        Assert.Equal(expected, IncomingPackage.PackageFileName(name));

    [Theory]
    [InlineData("notes")]
    [InlineData("flashcards")]
    [InlineData("mindmaps")]
    public async Task ADescribedPackageBecomesAnUploadWithoutACopy(string kind)
    {
        var client = await ClientAsync();
        var id = Stage("biology", Package("source.mnemo", [kind]));
        var staged = TransferStagingStore.ResolveIncoming(id)!;
        var bytes = await File.ReadAllBytesAsync(staged);

        var described = await client.GetFromJsonAsync<IncomingPackageDto>($"/api/transfer/incoming/{id}");
        Assert.Equal(new IncomingPackageDto("biology.mnemo", kind, bytes.Length), described);

        var adopted = await client.PostAsync($"/api/transfer/incoming/{id}/{kind}", null);
        Assert.Equal(HttpStatusCode.OK, adopted.StatusCode);
        var upload = await adopted.Content.ReadFromJsonAsync<TransferUploadDto>();
        Assert.Equal(id, upload!.UploadId);
        Assert.Equal("biology.mnemo", upload.FileName);
        Assert.Equal(bytes.Length, upload.SizeBytes);
        Assert.True(upload.CanImport);

        // The dialog's own upload id now names it, and the incoming routes no longer do.
        Assert.Null(TransferStagingStore.ResolveIncoming(id));
        var path = TransferStagingStore.ResolveUpload(id);
        Assert.Equal("biology.mnemo", Path.GetFileName(path));
        Assert.Equal(bytes, await File.ReadAllBytesAsync(path!));
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/transfer/incoming/{id}")).StatusCode);
    }

    [Fact]
    public async Task TheRouteRefusesABackupAndDiscardsItOnAdopt()
    {
        var client = await ClientAsync();
        var id = Stage("profile.mnemo-backup", Package("source.mnemo", ["notes"]));

        var described = await client.GetAsync($"/api/transfer/incoming/{id}");
        Assert.Equal(HttpStatusCode.BadRequest, described.StatusCode);
        var error = await described.Content.ReadFromJsonAsync<ErrorDto>();
        Assert.Equal(TransferStagingStore.ProfileBackupImportCode, error!.Error);

        var adopted = await client.PostAsync($"/api/transfer/incoming/{id}/notes", null);
        Assert.Equal(HttpStatusCode.BadRequest, adopted.StatusCode);
        Assert.Null(TransferStagingStore.ResolveIncoming(id));
        Assert.Null(TransferStagingStore.ResolveUpload(id));
    }

    [Fact]
    public async Task AFileThatIsNotAPackageIsRefusedAndNeverServed()
    {
        var client = await ClientAsync();
        var source = Path.Combine(_dir, "photo.jpg");
        File.WriteAllText(source, "not a zip");
        var id = Stage("photo.jpg", source);

        var described = await client.GetAsync($"/api/transfer/incoming/{id}");
        Assert.Equal(HttpStatusCode.BadRequest, described.StatusCode);
        Assert.Equal("unsupported_format", (await described.Content.ReadFromJsonAsync<ErrorDto>())!.Error);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/transfer/incoming/{id}/file")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsync($"/api/transfer/incoming/{id}/flashcards", null)).StatusCode);
        Assert.Null(TransferStagingStore.ResolveIncoming(id));
    }

    [Fact]
    public async Task TheRoutesNeverReachAnotherDialogsUpload()
    {
        var client = await ClientAsync();
        var (id, path) = TransferStagingStore.CreateUpload("deck.mnemo");
        _staged.Add(id);
        File.Copy(Package("source.mnemo", ["flashcards"]), path);

        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/transfer/incoming/{id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsync($"/api/transfer/incoming/{id}/flashcards", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/transfer/incoming/{id}")).StatusCode);
        Assert.Equal(path, TransferStagingStore.ResolveUpload(id));
    }

    [Fact]
    public async Task DeletingDiscardsTheIncomingFile()
    {
        var client = await ClientAsync();
        var id = Stage("biology.mnemo", Package("source.mnemo", ["notes"]));

        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/transfer/incoming/{id}")).StatusCode);
        Assert.Null(TransferStagingStore.ResolveIncoming(id));
    }

    [Theory]
    [InlineData("0123456789abcdef0123456789abcdef")]
    [InlineData("..")]
    [InlineData("not-an-id")]
    public async Task AnUnknownOrMalformedIdIsNotFound(string id)
    {
        var client = await ClientAsync();

        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/transfer/incoming/{id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsync($"/api/transfer/incoming/{id}/notes", null)).StatusCode);
    }

    [Theory]
    [InlineData("....")]
    [InlineData("not-an-id")]
    [InlineData("incoming")]
    public async Task DeletingAMalformedIdTouchesNothing(string id)
    {
        var client = await ClientAsync();
        var kept = Stage("biology.mnemo", Package("source.mnemo", ["notes"]));

        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/transfer/incoming/{id}")).StatusCode);
        Assert.NotNull(TransferStagingStore.ResolveIncoming(kept));
        Assert.True(Directory.Exists(TransferStagingStore.IncomingDirectory));
    }

    [Fact]
    public void TheSweepClearsAStaleIncomingFileAndKeepsAFreshOne()
    {
        var stale = Stage("old.mnemo", Package("old-source.mnemo", ["notes"]));
        var fresh = Stage("new.mnemo", Package("new-source.mnemo", ["notes"]));
        Directory.SetLastWriteTimeUtc(Path.Combine(TransferStagingStore.IncomingDirectory, stale), DateTime.UtcNow.AddHours(-7));

        TransferStagingStore.SweepStale();

        Assert.Null(TransferStagingStore.ResolveIncoming(stale));
        Assert.NotNull(TransferStagingStore.ResolveIncoming(fresh));
    }

    private string Stage(string name, string source)
    {
        var (id, path) = TransferStagingStore.CreateIncoming(name);
        File.Copy(source, path);
        _staged.Add(id);
        return id;
    }

    private string Package(string name, string[] payloads)
    {
        var entries = string.Join(",", payloads.Select(p => $$"""{ "payloadType": "{{p}}", "itemCount": 1, "path": "{{p}}/" }"""));
        return Zip(name, $$"""{ "format": "mnemo-package", "version": 1, "kind": "export", "entries": [{{entries}}] }""");
    }

    private static string LargeManifest() =>
        $$"""{ "format": "mnemo-package", "entries": [{ "payloadType": "notes" }], "pad": "{{new string('a', IncomingPackage.MaxManifestBytes)}}" }""";

    private string Zip(string name, string? manifest)
    {
        var path = Path.Combine(_dir, name);
        using var archive = ZipFile.Open(path, ZipArchiveMode.Create);
        if (manifest is not null)
        {
            using var writer = new StreamWriter(archive.CreateEntry("manifest.json").Open(), Encoding.UTF8);
            writer.Write(manifest);
        }
        using (var other = new StreamWriter(archive.CreateEntry("readme.txt").Open()))
            other.Write("payload");
        return path;
    }

    // Rewrites the uncompressed size an entry declares in both its local and central headers.
    private static void DeclareSize(string path, string entryName, uint size)
    {
        var bytes = File.ReadAllBytes(path);
        var name = Encoding.ASCII.GetBytes(entryName);
        for (var i = 0; i + 46 < bytes.Length; i++)
        {
            var signature = BinaryPrimitives.ReadUInt32LittleEndian(bytes.AsSpan(i));
            if (signature == 0x04034b50 && bytes.AsSpan(i + 30, name.Length).SequenceEqual(name))
                BinaryPrimitives.WriteUInt32LittleEndian(bytes.AsSpan(i + 22), size);
            else if (signature == 0x02014b50 && bytes.AsSpan(i + 46, name.Length).SequenceEqual(name))
                BinaryPrimitives.WriteUInt32LittleEndian(bytes.AsSpan(i + 24), size);
        }
        File.WriteAllBytes(path, bytes);
    }

    private async Task<HttpClient> ClientAsync()
    {
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        builder.Logging.ClearProviders();
        builder.Services.AddSingleton<IImportExportCoordinator>(new PackageCoordinator());
        builder.Services.AddSingleton<INoteSidMigrator>(new MigratedNotes());
        _app = builder.Build();
        _app.MapIncomingPackage();
        await _app.StartAsync();
        return _app.GetTestClient();
    }

    public async ValueTask DisposeAsync()
    {
        foreach (var id in _staged)
        {
            TransferStagingStore.DeleteIncoming(id);
            TransferStagingStore.DeleteUpload(id);
        }
        if (_app is not null)
            await _app.DisposeAsync();
        Directory.Delete(_dir, recursive: true);
    }

    /// <summary>Reads every kind's package format, and previews each file as importable.</summary>
    private sealed class PackageCoordinator : IImportExportCoordinator
    {
        public IReadOnlyList<ImportExportCapability> GetCapabilities(string? contentType = null) =>
        [
            new ImportExportCapability
            {
                ContentType = contentType ?? "notes",
                FormatId = $"{contentType}.mnemo",
                DisplayName = "Mnemo package",
                Extensions = [".mnemo"],
                SupportsImport = true,
                SupportsExport = true,
            },
        ];

        public Task<Result<ImportExportPreview>> PreviewImportAsync(ImportExportRequest request, CancellationToken cancellationToken = default) =>
            Task.FromResult(Result<ImportExportPreview>.Success(new ImportExportPreview
            {
                CanImport = true,
                ContentType = request.ContentType ?? "",
                FormatId = request.FormatId ?? "",
            }));

        public Task<Result<ImportExportResult>> ImportAsync(ImportExportRequest request, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<Result<ImportExportResult>> ExportAsync(ImportExportRequest request, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
    }

    private sealed class MigratedNotes : INoteSidMigrator
    {
        public bool IsComplete => true;

        public Task MigrateAsync(CancellationToken cancellationToken = default) => Task.CompletedTask;
    }
}
