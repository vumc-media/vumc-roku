sub init()
    m.top.functionName = "fetchLatestServices"
end sub

sub fetchLatestServices()
    result = {status:"error", services:[]}
    transfer = CreateObject("roUrlTransfer")
    transfer.SetCertificatesFile("common:/certs/ca-bundle.crt")
    transfer.InitClientCertificates()
    transfer.SetUrl("https://vumc-roku-status.versaillesumcworshipteam.workers.dev/latest")
    transfer.EnableEncodings(true)
    body = transfer.GetToString()
    if body <> invalid and body <> ""
        data = ParseJson(body)
        if data <> invalid and data.latestServices <> invalid
            result = data.latestServices
            ' v66.1 compatibility until the church deploys the new Worker.
            if result.services = invalid
                result.services = []
                if result.traditional <> invalid then result.services.Push(result.traditional)
                if result.contemporary <> invalid then result.services.Push(result.contemporary)
                if result.services.Count() = 2
                    a = result.services[0]
                    b = result.services[1]
                    if a.createdAt <> invalid and b.createdAt <> invalid
                        if b.createdAt > a.createdAt then result.services = [b,a]
                    end if
                end if
                for each video in result.services
                    if video.startAtSeconds = invalid then video.startAtSeconds = 310
                end for
            end if
        end if
    end if
    m.top.result = result
end sub
