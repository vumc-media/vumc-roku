sub init()
    m.top.functionName = "fetchLiveBadge"
end sub

sub fetchLiveBadge()
    transfer = CreateObject("roUrlTransfer")
    transfer.SetCertificatesFile("common:/certs/ca-bundle.crt")
    transfer.InitClientCertificates()
    transfer.SetUrl("https://vumc-roku-status.versaillesumcworshipteam.workers.dev/status")
    transfer.EnableEncodings(true)
    body = transfer.GetToString()
    if body = invalid or body = "" then
        m.top.result = {known:false}
        return
    end if
    data = ParseJson(body)
    if data = invalid or data.live = invalid then
        m.top.result = {known:false}
        return
    end if
    live = false
    if data.live.choices <> invalid
        for each choice in data.live.choices
            if choice <> invalid and choice.url <> invalid and choice.url <> "" then live = true
        end for
    else
        for each key in ["traditional","contemporary"]
            service = data.live[key]
            if service <> invalid and service.live = true then live = true
        end for
    end if
    m.top.result = {known:true, live:live}
end sub
