using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Host.Flashcards;
using Mnemo.Host.Mindmap;
using Mnemo.Host.Notes;

namespace Mnemo.Host.Transfer;

/// <summary>A package file another app asked us to open, as the page sees it.</summary>
public sealed record IncomingPackageDto(string FileName, string ContentType, long SizeBytes);

/// <summary>
/// Hands the page a package the Android shell staged from another app, so the page can run it
/// through the import dialog that takes its kind. The shell stages through
/// <see cref="TransferStagingStore.CreateIncoming"/>, so these routes see only those files and the
/// sweep covers them.
/// </summary>
public static class IncomingPackageEndpoints
{
    public static void MapIncomingPackage(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/transfer/incoming/{stagingId}", (string stagingId) =>
        {
            if (TransferStagingStore.ResolveIncoming(stagingId) is not { } path)
                return Gone();
            var check = IncomingPackage.Inspect(path);
            return check.IsPackage
                ? Results.Ok(new IncomingPackageDto(check.FileName!, check.ContentType!, new FileInfo(path).Length))
                : Results.BadRequest(new ErrorDto(check.ErrorCode!, Message(check.ErrorCode!)));
        });

        // Each kind's dialog takes the file as an upload of its own, without the bytes leaving the host.
        endpoints.MapPost("/api/transfer/incoming/{stagingId}/notes",
                (string stagingId, IImportExportCoordinator transfer, CancellationToken ct) =>
                    AdoptAsync(stagingId, (id, path) => NoteTransferEndpoints.DescribeStagedAsync(transfer, id, path, ct)))
            .RequireNotesMigrated();
        endpoints.MapPost("/api/transfer/incoming/{stagingId}/flashcards",
            (string stagingId, IImportExportCoordinator transfer, CancellationToken ct) =>
                AdoptAsync(stagingId, (id, path) => TransferEndpoints.DescribeStagedAsync(transfer, id, path, ct)));
        endpoints.MapPost("/api/transfer/incoming/{stagingId}/mindmaps",
            (string stagingId, IImportExportCoordinator transfer, CancellationToken ct) =>
                AdoptAsync(stagingId, (id, path) => MindmapTransferEndpoints.DescribeStagedAsync(transfer, id, path, ct)));

        endpoints.MapDelete("/api/transfer/incoming/{stagingId}", (string stagingId) =>
        {
            TransferStagingStore.DeleteIncoming(stagingId);
            return Results.NoContent();
        });
    }

    private static async Task<IResult> AdoptAsync(string stagingId, Func<string, string, Task<IResult>> describe)
    {
        if (TransferStagingStore.ResolveIncoming(stagingId) is not { } path)
            return Gone();
        var check = IncomingPackage.Inspect(path);
        if (!check.IsPackage)
        {
            TransferStagingStore.DeleteIncoming(stagingId);
            return Results.BadRequest(new ErrorDto(check.ErrorCode!, Message(check.ErrorCode!)));
        }
        if (TransferStagingStore.AdoptIncoming(stagingId, check.FileName!) is not { } adopted)
            return Gone();
        return await describe(stagingId, adopted).ConfigureAwait(false);
    }

    private static IResult Gone() => Results.NotFound(new ErrorDto("not_found", "The file is no longer available."));

    private static string Message(string code) => code switch
    {
        TransferStagingStore.ProfileBackupImportCode => TransferStagingStore.ProfileBackupImportMessage,
        "file_too_large" => $"The file exceeds the {TransferLimits.MaxFileMegabytes} MB limit.",
        "empty_upload" => "The file is empty.",
        _ => "This file is not a Mnemo package.",
    };
}
